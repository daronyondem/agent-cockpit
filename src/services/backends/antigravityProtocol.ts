import type { ChildProcess } from 'child_process';
import { AntigravityReadinessError } from './antigravityReadinessError';
import type { AntigravityRecord, AntigravityReply, AntigravityRpcDiagnostics, AntigravityRpcId, AntigravityRpcMessage } from '../../types';
export type { AntigravityRecord, AntigravityReply, AntigravityRpcDiagnostics, AntigravityRpcId, AntigravityRpcMessage } from '../../types';

const MAX_FRAME_BYTES = 32 * 1024 * 1024;
const ANTIGRAVITY_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/;

export function isValidAntigravityVersion(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && ANTIGRAVITY_VERSION_PATTERN.test(value);
}

export function antigravityRecord(value: unknown): AntigravityRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as AntigravityRecord : {};
}

export class AntigravityRpcError extends Error {
  constructor(message: string, readonly code: number, readonly data?: unknown) { super(message); }
}

function validMessage(value: unknown): value is AntigravityRpcMessage {
  const frame = antigravityRecord(value);
  if (frame.jsonrpc !== '2.0') return false;
  const hasId = Object.hasOwn(frame, 'id');
  if (hasId && !(typeof frame.id === 'string' || typeof frame.id === 'number' && Number.isSafeInteger(frame.id))) return false;
  const hasResult = Object.hasOwn(frame, 'result');
  const hasError = Object.hasOwn(frame, 'error');
  if (Object.hasOwn(frame, 'method')) {
    return typeof frame.method === 'string' && frame.method.length > 0 && !hasResult && !hasError
      && (!Object.hasOwn(frame, 'params') || frame.params === antigravityRecord(frame.params));
  }
  if (!hasId || hasResult === hasError || Object.hasOwn(frame, 'params')) return false;
  if (hasError) {
    const detail = antigravityRecord(frame.error);
    return Number.isSafeInteger(detail.code) && typeof detail.message === 'string';
  }
  return frame.result !== undefined;
}

/** Dedicated Antigravity ACP v1 JSONL framing; no launch, auth or session policy. */
export class AntigravityAcpClient {
  /** Closing signal only. Await close() separately to prove cleanup completed. */
  readonly closed: Promise<Error>;
  private finishClosed!: (error: Error) => void;
  private failure: Error | null = null;
  private cleanupPromise: Promise<void> | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; onResult?: (value: unknown) => void; timer?: NodeJS.Timeout }>();
  private reverse = new Map<AntigravityRpcId, { claimed: boolean; owner?: symbol; response?: AntigravityRpcMessage }>();
  private listeners = new Map<symbol, (message: AntigravityRpcMessage, reply?: AntigravityReply) => boolean | void>();
  private decoder = new TextDecoder('utf-8', { fatal: true });
  private buffer = '';
  private frameBytes = 0;
  private stdoutBytes = 0;
  private stderrBytes = 0;
  private inputEnded = false;
  private outputDrainTimer?: NodeJS.Timeout;
  private readonly maxFrameBytes: number;

  constructor(readonly process: ChildProcess, private readonly cleanup: () => Promise<void>, maxFrameBytes = MAX_FRAME_BYTES) {
    this.maxFrameBytes = Number.isSafeInteger(maxFrameBytes) && maxFrameBytes > 0 ? Math.min(maxFrameBytes, MAX_FRAME_BYTES) : MAX_FRAME_BYTES;
    this.closed = new Promise(resolve => { this.finishClosed = resolve; });
    process.stdout?.on('data', (chunk: Buffer) => this.read(chunk));
    process.stdout?.on('end', () => {
      void this.close(new Error(this.frameBytes ? 'Truncated Antigravity ACP frame' : 'Antigravity ACP stdout ended'));
    });
    process.stdout?.on('close', () => { void this.close(new Error(this.frameBytes ? 'Truncated Antigravity ACP frame' : 'Antigravity ACP stdout closed')); });
    process.stdin?.on('finish', () => { if (!this.inputEnded) void this.close(new Error('Antigravity ACP input ended')); });
    process.stdin?.on('close', () => { if (!this.inputEnded) void this.close(new Error('Antigravity ACP input closed')); });
    process.stderr?.on('data', (chunk: Buffer) => { if (!this.failure) this.stderrBytes += chunk.length; });
    for (const stream of [process.stdin, process.stdout, process.stderr]) {
      stream?.on('error', () => { void this.close(new Error('Antigravity ACP pipe failed')); });
    }
    process.on('error', () => { void this.close(new Error('Antigravity ACP process failed')); });
    // Descendants can hold inherited pipes open after the root has exited.
    process.on('exit', () => {
      if (this.inputEnded && !this.failure && process.stdout && !process.stdout.readableEnded) {
        // Intentional EOF must validate remaining output, even after root exit.
        this.outputDrainTimer = setTimeout(() => { void this.close(new Error('Antigravity ACP output drain timed out')); }, 2_000);
      } else void this.close(new Error('Antigravity ACP process exited'));
    });
    process.on('close', () => { void this.close(new Error('Antigravity ACP process closed')); });
    if (!process.stdin || !process.stdout) void this.close(new Error('Antigravity ACP pipes unavailable'));
  }

  get isClosed(): boolean { return this.failure !== null; }
  get diagnostics(): AntigravityRpcDiagnostics { return { stdoutBytes: this.stdoutBytes, stderrBytes: this.stderrBytes }; }

  /** Return exactly true to own this frame's reply handle; unsubscribe rejects pending ownership. */
  subscribe(listener: (message: AntigravityRpcMessage, reply?: AntigravityReply) => boolean | void): () => void {
    const token = Symbol();
    if (!this.failure) this.listeners.set(token, listener);
    return () => {
      if (!this.listeners.delete(token)) return;
      for (const [id, entry] of this.reverse) {
        if (entry.owner !== token) continue;
        entry.owner = undefined;
        entry.response = undefined;
        if (entry.claimed) {
          this.reverse.delete(id);
          this.write({ jsonrpc: '2.0', id, error: { code: -32601, message: 'No active Antigravity interaction' } });
        }
      }
    };
  }

  /** Zero disables the deadline; timeout otherwise retires the entire transport. */
  request(method: string, params: AntigravityRecord = {}, timeoutMs = 45_000, onResult?: (value: unknown) => void): Promise<unknown> {
    if (this.failure) return Promise.reject(this.failure);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs > 0 ? setTimeout(() => {
        // Native work may still be running. Never retry or reuse this transport.
        void this.close(new Error('Antigravity ACP request timed out'));
      }, timeoutMs) : undefined;
      this.pending.set(id, { resolve, reject, timer, onResult });
      this.write({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method: string, params: AntigravityRecord = {}): void { this.write({ jsonrpc: '2.0', method, params }); }

  /** Intentional EOF keeps stdout validation/subscribers active until native exit. */
  endInput(): void {
    if (this.failure || this.inputEnded) return;
    this.inputEnded = true;
    try { this.process.stdin?.end(); }
    catch { void this.close(new Error('Antigravity ACP input close failed')); }
  }

  /** Every caller observes the same drain promise, including cleanup rejection. */
  close(error = new Error('Antigravity ACP runtime stopped')): Promise<void> {
    if (this.cleanupPromise) return this.cleanupPromise;
    this.failure = error;
    clearTimeout(this.outputDrainTimer);
    this.finishClosed(error);
    for (const entry of this.pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
    this.pending.clear();
    this.reverse.clear();
    this.listeners.clear();
    this.buffer = '';
    this.frameBytes = 0;
    this.decoder = new TextDecoder('utf-8', { fatal: true });
    this.cleanupPromise = Promise.resolve().then(this.cleanup);
    // Event-originated failure has no awaiting caller; close() still propagates it.
    void this.cleanupPromise.catch(() => {});
    return this.cleanupPromise;
  }

  private answer(id: AntigravityRpcId, entry: { claimed: boolean; owner?: symbol; response?: AntigravityRpcMessage }, token: symbol, response: AntigravityRpcMessage): boolean {
    if (this.failure || this.reverse.get(id) !== entry || entry.owner !== token || !this.listeners.has(token) || entry.response) return false;
    if (!entry.claimed) {
      // Synchronous answers are sent only after the listener explicitly claims.
      entry.response = response;
      return true;
    }
    this.reverse.delete(id);
    return this.write(response);
  }

  private write(message: AntigravityRpcMessage): boolean {
    if (this.failure) return false;
    try {
      if (!validMessage(message) || !this.process.stdin?.writable) throw new Error('Invalid write');
      const line = JSON.stringify(message);
      if (Buffer.byteLength(line) > this.maxFrameBytes) {
        void this.close(new Error('Antigravity ACP frame too large'));
        return false;
      }
      this.process.stdin.write(`${line}\n`, error => {
        if (error) void this.close(new Error('Antigravity ACP write failed'));
      });
      return !this.failure;
    } catch {
      void this.close(new Error('Antigravity ACP write failed'));
      return false;
    }
  }

  private read(chunk: Buffer): void {
    if (this.failure) return;
    this.stdoutBytes += chunk.length;
    let offset = 0;
    while (offset < chunk.length) {
      const newline = chunk.indexOf(10, offset);
      const end = newline === -1 ? chunk.length : newline;
      // Count raw bytes before decoding, including incomplete UTF-8 sequences.
      this.frameBytes += end - offset;
      if (this.frameBytes > this.maxFrameBytes) { void this.close(new Error('Antigravity ACP frame too large')); return; }
      try {
        this.buffer += this.decoder.decode(chunk.subarray(offset, end), { stream: true });
        if (newline !== -1) this.buffer += this.decoder.decode();
      } catch { void this.close(new Error('Malformed Antigravity ACP frame')); return; }
      if (newline === -1) return;
      const line = this.buffer;
      this.buffer = '';
      this.frameBytes = 0;
      offset = newline + 1;
      if (!line.trim()) continue;
      let message: AntigravityRpcMessage;
      try {
        const parsed: unknown = JSON.parse(line);
        if (!validMessage(parsed)) throw new Error('Invalid envelope');
        message = parsed;
      } catch { void this.close(new Error('Malformed Antigravity ACP frame')); return; }
      this.dispatch(message);
      if (this.failure) return;
    }
  }

  private dispatch(message: AntigravityRpcMessage): void {
    if (message.method !== undefined) {
      const id = message.id;
      const entry: { claimed: boolean; owner?: symbol; response?: AntigravityRpcMessage } = { claimed: false };
      if (id !== undefined) {
        if (this.reverse.has(id)) { void this.close(new Error('Duplicate Antigravity ACP request ID')); return; }
        this.reverse.set(id, entry);
      }
      try {
        for (const [token, listener] of [...this.listeners]) {
          if (!this.listeners.has(token)) continue;
          let reply: AntigravityReply | undefined;
          if (id !== undefined) {
            entry.owner = token;
            reply = Object.freeze({
              id,
              respond: (result: unknown) => this.answer(id, entry, token, { jsonrpc: '2.0', id, result }),
              reject: (text = 'No active Antigravity interaction') => this.answer(id, entry, token, { jsonrpc: '2.0', id, error: { code: -32601, message: text } }),
            });
          }
          const claimed = listener(message, reply) === true;
          if (this.failure) return;
          if (id === undefined) continue;
          if (claimed && this.listeners.has(token) && entry.owner === token) {
            entry.claimed = true;
            if (entry.response) { this.reverse.delete(id); this.write(entry.response); }
            return;
          }
          entry.owner = undefined;
          entry.response = undefined;
        }
        if (id !== undefined) {
          this.reverse.delete(id);
          this.write({ jsonrpc: '2.0', id, error: { code: -32601, message: 'No active Antigravity interaction' } });
        }
      } catch (error) { void this.close(error instanceof AntigravityReadinessError ? error : new Error('Antigravity ACP listener failed')); }
    } else if (typeof message.id === 'number') {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new AntigravityRpcError(message.error.message, message.error.code, message.error.data));
      else {
        try { entry.onResult?.(message.result); entry.resolve(message.result); }
        catch (failure) {
          const error = failure instanceof AntigravityReadinessError ? failure : new Error('Antigravity ACP result handler failed');
          entry.reject(error); void this.close(error);
        }
      }
    }
  }
}
