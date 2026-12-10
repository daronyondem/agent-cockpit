import assert from 'assert/strict';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { setTimeout as delay } from 'timers/promises';
import { resolveAntigravityRuntime } from '../src/services/backends/antigravityRuntime';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';
import { awaitProbeExit } from './antigravityProbe';

async function main() {
  assert.equal(process.env.ANTIGRAVITY_IDENTITY_PROBE, '1'); assert.equal(process.platform, 'darwin');
  const root = await fs.realpath(await fs.mkdtemp('/tmp/agy-identity-')); await fs.chmod(root, 0o700);
  const helper = path.join(root, 'inspector'); const exec = promisify(execFile);
  await exec('/usr/bin/xcrun', ['clang', '-O2', '-Wall', '-Wextra', '-Werror', path.join(__dirname, 'antigravity-process-inspector.c'), '-lbsm', '-o', helper], { timeout: 30_000 });
  const candidate = await resolveAntigravityRuntime({ profile: { id: 'identity', name: 'Identity', harness: 'antigravity', authMode: 'account', command: helper, createdAt: '', updatedAt: '' }, cwd: root, workspaceId: 'synthetic' });
  const inspector = antigravityMacInspector(candidate.executable); const token = crypto.randomUUID();
  const child = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});setTimeout(()=>process.exit(7),15000);setInterval(()=>{},1000)"], { detached: true, stdio: 'ignore', env: { PATH: '/usr/bin:/bin', [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token } });
  const scope = new AntigravityProcessScope(child, token, inspector);
  let passed = false;
  let stage = 'snapshot';
  let failure: string | undefined;
  let captured: Awaited<ReturnType<typeof inspector.snapshot>>[number] | undefined;
  try {
    const deadline = Date.now() + 5000;
    let identity;
    do { identity = (await inspector.snapshot([child.pid!])).find(row => row.pid === child.pid); if (!identity) await delay(20); } while (!identity && Date.now() < deadline);
    assert.ok(identity); assert.ok(identity.startMicros && identity.realUid === process.getuid?.());
    captured = identity;
    stage = 'mismatch-control';
    await assert.rejects(inspector.signal({ ...identity, startMicros: String(BigInt(identity.startMicros) + 1n) }, 'SIGKILL'));
    await assert.rejects(inspector.signal({ ...identity, realUid: identity.realUid + 1 }, 'SIGKILL'));
    process.kill(child.pid!, 0);
    stage = 'watch';
    scope.watch(); while (!scope.hasObserved(child.pid!)) { assert.ok(Date.now() < deadline); await delay(20); }
    await delay(100); stage = 'drain'; await scope.stop(); await awaitProbeExit(child);
    assert.equal(child.signalCode, 'SIGKILL');
    passed = true;
  } catch (error) {
    const known = ['Antigravity process cleanup could not verify ownership', 'Antigravity process cleanup lost its live root',
      'Antigravity process cleanup has an unverified observation gap', 'Antigravity process cleanup ownership changed',
      'Antigravity pinned executable changed', 'Antigravity native snapshot is invalid', 'Antigravity native process inspection failed',
      'Antigravity native marker identity unavailable', 'Antigravity owned-process termination failed'];
    failure = error instanceof Error && (known.includes(error.message) || /^Antigravity native (?:(?:signal|snapshot) failed \([2345]\)|metadata read failed \(\d+,\d+\))$/.test(error.message)) ? error.message : 'identity-probe-failed';
    throw error;
  } finally {
    try {
      await scope.stop().catch(() => {});
      if (child.exitCode === null && child.signalCode === null) {
        if (captured) await inspector.signal(captured, 'SIGKILL');
      }
      // Fixture self-exit bounds pre-capture failure without numeric-PID fallback.
      await awaitProbeExit(child, 20_000);
    } catch { passed = false; failure ||= 'cleanup-unverified'; }
    await fs.writeFile(path.join(root, 'report.json'), JSON.stringify({ passed, subsecondIdentityVerified: passed, uidMismatchRejected: passed,
      startMismatchRejected: passed, checkedTermKillDrain: passed, escapedChildContainmentVerified: false, helperPath: helper,
      failedStage: passed ? undefined : stage, failure, diagnostics: scope.diagnostics }, null, 2), { mode: 0o600 });
    process.stdout.write(`Private identity evidence: ${root}\n`);
  }
}
main().catch(() => { process.stderr.write('Native process identity probe failed.\n'); process.exitCode = 1; });
