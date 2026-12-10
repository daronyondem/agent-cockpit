import crypto from 'crypto';
import path from 'path';
import type { AntigravityRuntimeLease, AntigravityProcessorJob } from '../../types';
import { BackendCleanupError, type RunOneShotOptions } from './base';
import { AntigravitySessions } from './antigravitySessions';
import { AntigravityNativeRuntime } from './antigravityNativeRuntime';
import { resolveAntigravityChatRuntime } from './antigravityRuntime';
import { antigravityMcpServers, antigravityMcpToolNames } from './antigravityMcp';
import { runAntigravityProcessorTurn } from './antigravityProcessorTurn';
import { antigravityImageVerified, antigravityReadProcessorImages } from './antigravityAttachments';
import type { AntigravityAdmission } from './antigravityAdmission';

/** Explicit tool-enabled jobs only; these sessions never replay chat or enable Memory. */
export class AntigravityShots {
  private readonly jobs = new Set<AntigravityProcessorJob>();
  private permanent = false;
  private cleanupFailed = false;
  private shutdownDrain?: Promise<void>;

  constructor(
    private readonly sessions: AntigravitySessions,
    private readonly workingDir: string | null,
    private readonly admission?: AntigravityAdmission,
  ) {}

  get hasActiveWork(): boolean {
    return this.jobs.size > 0 || Boolean(this.shutdownDrain);
  }

  assertAdmission(): void {
    if (this.cleanupFailed) {
      throw new BackendCleanupError('Antigravity processor cleanup failed; processor admission is closed');
    }
    this.admission?.assert();
    if (this.permanent || this.shutdownDrain) throw new Error('Antigravity processor admission is closed');
  }

  run(prompts: readonly string[], options: RunOneShotOptions): Promise<string[]> {
    try {
      this.assertAdmission();
      if (options.allowTools !== true) throw new Error('Antigravity processors require allowTools:true; tool-free Memory is not supported');
      if (!options.cliProfile) throw new Error('Antigravity processors require an explicit CLI profile');
      if (options.attachments?.length && !antigravityImageVerified(options.model)) throw new Error('Antigravity processor image model is not verified');
      if (!Array.isArray(prompts) || prompts.length > 32 || Array.from(prompts).some(text => typeof text !== 'string'
        || !text.trim() || text.includes('\0') || Buffer.byteLength(text) > 4 * 1024 * 1024)) throw new Error('Antigravity processor prompts are invalid');
      const timeout = options.timeoutMs ?? 60_000;
      if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2_147_483_647) throw new Error('Antigravity processor timeout is invalid');
      if (options.abortSignal?.aborted) throw new Error('Antigravity processor cancelled');
      const mcp = antigravityMcpServers(options.mcpServers);
      if (!prompts.length) return Promise.resolve([]);
      const id = `antigravity-processor:${crypto.randomUUID()}`, controller = new AbortController();
      const deadline = Date.now() + timeout;
      let failure: Error | undefined, draining: Promise<void> | undefined;
      const job: AntigravityProcessorJob = { done: Promise.resolve([]), cancel: message => {
        if (failure) return;
        failure = new Error(message);
        draining = Promise.resolve().then(() => this.sessions.reset(id));
        void draining.catch(() => { this.cleanupFailed = true; this.admission?.fail(); });
        controller.abort();
      } };
      const check = () => {
        if (!failure && Date.now() >= deadline) job.cancel('Antigravity processor timed out');
        if (failure) throw failure;
      };
      const checkAdmission = () => {
        check();
        if (this.cleanupFailed) {
          throw new BackendCleanupError('Antigravity processor cleanup failed; new native work remains blocked');
        }
        this.admission?.assert();
      };
      const abort = () => job.cancel('Antigravity processor cancelled');
      const timer = setTimeout(() => job.cancel('Antigravity processor timed out'), timeout);
      options.abortSignal?.addEventListener('abort', abort, { once: true });
      this.jobs.add(job);
      job.done = Promise.resolve().then(async () => {
        let lease: AntigravityRuntimeLease | undefined;
        try {
          checkAdmission();
          const imageBytes = options.attachmentImageBytes ? options.attachmentImageBytes.map(bytes => Buffer.from(bytes))
            : await this.resolveOwned(antigravityReadProcessorImages(options.attachments || [], controller.signal), controller.signal);
          checkAdmission();
          const cwd = path.resolve(options.workingDir || this.workingDir || process.cwd());
          const candidate = await this.resolveOwned(resolveAntigravityChatRuntime({ profile: options.cliProfile!, cwd, workspaceId: id }), controller.signal);
          checkAdmission();
          lease = await this.sessions.acquire(id, candidate, controller.signal);
          check();
          if (!(lease.runtime instanceof AntigravityNativeRuntime)) throw new Error('Antigravity native processor runtime is unavailable');
          const runtime = lease.runtime;
          await runtime.prepare({ mcpServers: mcp });
          check();
          const outputs: string[] = [];
          for (const text of prompts) {
            checkAdmission();
            const output = await runAntigravityProcessorTurn(runtime, { text, model: options.model, effort: options.effort,
              mcpToolNames: antigravityMcpToolNames(mcp), signal: controller.signal, attachments: options.attachments, imageBytes });
            check(); outputs.push(output);
          }
          return outputs;
        } catch (error) {
          if (error instanceof BackendCleanupError) throw error;
          throw failure || new Error('Antigravity processor execution failed');
        } finally {
          try {
            const cleanup = await Promise.allSettled([draining, this.sessions.reset(id)]);
            if (cleanup.some(result => result.status === 'rejected')) {
              this.cleanupFailed = true;
              this.admission?.fail();
              throw new BackendCleanupError('Antigravity processor cleanup failed; new native work remains blocked');
            }
            check();
          } finally {
            clearTimeout(timer); options.abortSignal?.removeEventListener('abort', abort);
            lease?.release(); this.jobs.delete(job);
          }
        }
      });
      if (options.abortSignal?.aborted) abort();
      return job.done;
    } catch (error) { return Promise.reject(error); }
  }

  shutdown(permanent = false): Promise<void> {
    this.permanent ||= permanent;
    if (this.shutdownDrain) return this.shutdownDrain;
    const jobs = [...this.jobs];
    this.shutdownDrain = Promise.resolve().then(async () => {
      await Promise.allSettled(jobs.map(job => job.done));
      if (this.cleanupFailed || this.admission?.isFailed) {
        this.cleanupFailed = true;
        this.admission?.fail();
        throw new Error('Antigravity processor shutdown cleanup failed');
      }
    }).finally(() => { if (!this.cleanupFailed && !this.admission?.isFailed) this.shutdownDrain = undefined; });
    void this.shutdownDrain.catch(() => {});
    for (const job of jobs) job.cancel('Antigravity processor cancelled during shutdown');
    return this.shutdownDrain;
  }

  private async resolveOwned<Value>(pending: Promise<Value>, signal: AbortSignal): Promise<Value> {
    let abort: (() => void) | undefined;
    try {
      return await Promise.race([pending, new Promise<never>((_, reject) => {
        abort = () => reject(new Error('Antigravity processor cancelled'));
        signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort();
      })]);
    } finally { if (abort) signal.removeEventListener('abort', abort); }
  }
}
