import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import type { CliAuthCheckResult, CliProfile } from '../../types';
import type { AntigravityReadinessReason } from '../../contracts/antigravity';
import { AntigravitySessions } from './antigravitySessions';
import { resolveAntigravityChatRuntime } from './antigravityRuntime';
import { AntigravityNativeRuntime, startAntigravityNativeRuntime } from './antigravityNativeRuntime';
import { antigravityModels } from './antigravityModels';
import { guardAntigravityVerification, verifyAntigravityInference } from './antigravityAuthVerification';
import { antigravityReadinessError } from './antigravityErrors';
import { AntigravityReadinessError } from './antigravityReadinessError';
import type { AntigravityAdmission } from './antigravityAdmission';

const OUTPUT: Record<AntigravityReadinessReason, string> = {
  verified: 'Existing Antigravity terminal login verified by one fresh request.',
  'executable-missing': 'Antigravity executable was not found. Install the standalone CLI in your terminal or via Install Doctor.',
  'runtime-unsupported': 'Antigravity requires a standalone macOS arm64 binary.',
  'profile-unsupported': 'Antigravity requires shared terminal authentication without a separate configuration home or authentication overrides.',
  'helper-unavailable': 'Antigravity packaged process helper is unavailable. Repair the application build before checking again.',
  'authentication-required': 'Antigravity requires existing terminal authentication. Complete login in your terminal, then explicitly check again.',
  'configuration-unavailable': 'Antigravity did not provide a valid native configuration catalog. Authentication is unknown.',
  'request-failed': 'Antigravity native request failed. Authentication is unknown; no network, quota or model-access cause was verified.',
  'verification-failed': 'Antigravity did not complete the exact fresh verification reply. Authentication is unknown.',
  cancelled: 'Antigravity check cancelled. Authentication is unknown.',
  'cleanup-failed': 'Antigravity check cleanup failed. Authentication is unknown; restart the server before another check.',
};

/** One fresh inference. Discovery and a successful launch are not authentication evidence. */
export async function checkAntigravityProfile(
  profile: CliProfile,
  signal?: AbortSignal,
  admission?: AntigravityAdmission,
): Promise<CliAuthCheckResult> {
  const sessions = new AntigravitySessions(startAntigravityNativeRuntime), id = crypto.randomUUID();
  let root: string | undefined;
  let lease: Awaited<ReturnType<AntigravitySessions['acquire']>> | undefined;
  let removeGuard: (() => void) | undefined, removeActive: (() => void) | undefined;
  let available = false, reason: AntigravityReadinessReason = 'request-failed';
  let modelCount: number | undefined;
  try {
    if (signal?.aborted) throw new AntigravityReadinessError('cancelled', OUTPUT.cancelled);
    if (admission?.isFailed) throw new AntigravityReadinessError('cleanup-failed', OUTPUT['cleanup-failed']);
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-cockpit-antigravity-check-'));
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: root, workspaceId: id });
    if (admission?.isFailed) throw new AntigravityReadinessError('cleanup-failed', OUTPUT['cleanup-failed']);
    available = true;
    lease = await sessions.acquire(id, candidate, signal);
    const runtime = lease.runtime;
    if (!(runtime instanceof AntigravityNativeRuntime)) throw new Error('Antigravity native runtime unavailable');
    await runtime.prepare({});
    modelCount = antigravityModels(runtime.session!.configOptions, runtime.nativeImage, undefined, runtime.version).length;
    if (signal?.aborted) throw new Error('Antigravity check cancelled');
    removeGuard = guardAntigravityVerification(runtime.client, () => runtime.session!.sessionId);
    removeActive = runtime.activate(() => {});
    await verifyAntigravityInference(runtime.client, runtime.session!.sessionId);
    if (runtime.isClosed) throw new Error('Antigravity verification was interrupted');
    reason = 'verified';
  } catch (error) {
    reason = signal?.aborted ? 'cancelled' : antigravityReadinessError(error, OUTPUT['request-failed']).reason;
  } finally {
    // A rejected drain must remain rejected: the auth service latches its admission barrier.
    // Retain guards through EOF and retain the scratch evidence when cleanup is unproved.
    const intentionalClose = new Error('Antigravity readiness check completed');
    const runtime = lease?.runtime instanceof AntigravityNativeRuntime ? lease.runtime : undefined;
    if (reason === 'verified' && runtime) {
      // Claim deliberate retirement synchronously before disposal's microtasks.
      // A prior guard failure retains its distinct identity even when cleanup succeeds.
      void runtime.client.close(intentionalClose).catch(() => {});
    }
    try {
      await sessions.shutdown(true);
      if (reason === 'verified' && runtime && await runtime.client.closed !== intentionalClose) reason = 'request-failed';
    } catch (error) {
      admission?.fail();
      throw error;
    } finally { lease?.release(); removeActive?.(); removeGuard?.(); }
    if (root) {
      try { await fs.rm(root, { recursive: true, force: true }); }
      catch { reason = 'request-failed'; }
    }
  }
  if (signal?.aborted) reason = 'cancelled';
  const authenticated = reason === 'verified' ? true : reason === 'authentication-required' ? false : null;
  const status = reason === 'verified' ? 'ok' : reason === 'authentication-required' ? 'not-authenticated'
    : reason === 'executable-missing' || reason === 'helper-unavailable' ? 'unavailable'
      : reason === 'runtime-unsupported' || reason === 'profile-unsupported' ? 'unsupported' : 'error';
  return { profileId: profile.id, harness: 'antigravity', command: profile.command || 'agy', available, authenticated,
    status, output: OUTPUT[reason], antigravity: { reason },
    ...(modelCount !== undefined ? { modelsAvailable: modelCount > 0, modelCount }
      : { modelsAvailable: false, modelListError: 'Antigravity native configuration catalog was not verified.' }) };
}
