import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';
import { awaitProbeExit } from './antigravityProbe';
import type { AntigravityProcessIdentity } from '../src/types';

const { buildAntigravityNative } = require('./build-antigravity-native');
const { makeReleasePackage } = require('./package-release');

async function main() {
  assert.equal(process.env.ANTIGRAVITY_PACKAGING_PROBE, '1');
  assert.ok(process.platform === 'darwin' && process.arch === 'arm64');
  const root = await fs.realpath(await fs.mkdtemp('/tmp/agy-packaging-')); await fs.chmod(root, 0o700);
  const repo = path.resolve(__dirname, '..'), exec = promisify(execFile);
  const report: Record<string, unknown> = { passed: false, modelPrompts: 0, nativeAgyExecuted: false,
    platform: process.platform, arch: process.arch, sourceCompilationAtStartup: false, escapedChildContainmentVerified: false };
  try {
    const bundle = path.join(root, 'build'); buildAntigravityNative({ root: repo, outDir: bundle });
    const release = makeReleasePackage({ root: repo, outDir: path.join(root, 'assets'), version: '0.0.0-antigravity-native-research', nativeHelperDir: bundle });
    await exec('/usr/bin/tar', ['-xzf', release.tarballPath, '-C', root], { timeout: 30000, maxBuffer: 1048576 });
    const appRoot = path.join(root, release.manifest.packageRoot);
    const pin = await resolveAntigravityNativeHelper(appRoot), inspector = antigravityMacInspector(pin);
    assert.equal(pin.sha256, release.manifest.nativeHelpers[0].sha256);
    report.packagedHashVerified = true;
    const token = crypto.randomUUID();
    const child = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});setTimeout(()=>process.exit(7),15000);process.stdout.write('ready\\n');setInterval(()=>{},1000)"],
      { detached: true, env: { PATH: '/usr/bin:/bin', [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token }, stdio: ['ignore', 'pipe', 'ignore'] });
    const scope = new AntigravityProcessScope(child, token, inspector);
    let captured: AntigravityProcessIdentity | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Fixture readiness failed')), 5000);
        child.once('error', () => { clearTimeout(timer); reject(new Error('Fixture failed')); });
        child.stdout!.once('data', () => { clearTimeout(timer); resolve(); });
      });
      captured = (await inspector.snapshot([child.pid!])).find(item => item.pid === child.pid);
      assert.ok(captured); scope.watch();
      const deadline = Date.now() + 5000;
      while (!scope.hasObserved(child.pid!)) { assert.ok(Date.now() < deadline); await new Promise(resolve => setTimeout(resolve, 20)); }
      await scope.stop(); await awaitProbeExit(child); assert.equal(child.signalCode, 'SIGKILL');
      report.checkedPackagedTermKillDrain = true;
    } finally {
      await scope.stop().catch(() => {});
      if (captured && child.exitCode === null && child.signalCode === null) await inspector.signal(captured, 'SIGKILL');
      await awaitProbeExit(child, 20000);
    }
    await fs.appendFile(pin.path, 'changed');
    await assert.rejects(resolveAntigravityNativeHelper(appRoot));
    report.modifiedPackagedHelperRejected = true; report.passed = true;
  } finally {
    await fs.writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    process.stdout.write(`Private packaging evidence: ${root}\n`);
  }
}
main().catch(() => { process.stderr.write('Antigravity packaging probe failed.\n'); process.exitCode = 1; });
