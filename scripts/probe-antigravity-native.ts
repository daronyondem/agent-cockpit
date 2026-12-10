import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { resolveAntigravityRuntime, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';
import { ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';
import { nativeProbeSandbox, probeNativeVersion, runAnonymousProbeProcess } from './antigravityProbe';

const BASELINE_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';

async function digest(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const handle = await fs.open(file, 'r');
  try { for await (const chunk of handle.createReadStream()) hash.update(chunk); }
  finally { await handle.close(); }
  return hash.digest('hex');
}

async function main() {
  assert.equal(process.env.ANTIGRAVITY_NATIVE_PROBE, '1', 'Set ANTIGRAVITY_NATIVE_PROBE=1 for anonymous native inspection');
  assert.ok(process.platform === 'darwin' && process.arch === 'arm64', 'Probe currently inspects macOS arm64 only');
  const source = process.env.ANTIGRAVITY_PROBE_COMMAND;
  assert.ok(source && path.isAbsolute(source), 'Select an absolute retained official executable with ANTIGRAVITY_PROBE_COMMAND');
  const repo = await fs.realpath(path.resolve(__dirname, '..'));
  const originalHome = await fs.realpath(os.homedir());
  const root = await fs.realpath(await fs.mkdtemp('/tmp/cockpit-antigravity-native-'));
  await fs.chmod(root, 0o700);
  const report: Record<string, unknown> = { startedAt: new Date().toISOString(), platform: process.platform,
    arch: process.arch, os: os.release(), node: process.version, cliVersion: '1.5.9', executableSha256: BASELINE_SHA256,
    revision: spawnSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),
    dirty: Boolean(spawnSync('git', ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' }).stdout.trim()),
    authenticated: false, modelPrompts: 0, productionLaunchEnabled: false };
  let stage = 'binary-preflight';
  try {
    assert.equal(await digest(source), BASELINE_SHA256, 'Review probe before selecting another distribution');
    const command = path.join(root, 'antigravity');
    await fs.copyFile(source, command); await fs.chmod(command, 0o700);
    const home = path.join(root, 'home'), cwd = path.join(root, 'workspace'), tmp = path.join(root, 'tmp');
    for (const directory of [home, cwd, tmp]) await fs.mkdir(directory, { mode: 0o700 });
    const env = { HOME: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TMPDIR: tmp, LANG: 'en_US.UTF-8',
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
    const runtime = await resolveAntigravityRuntime({ profile: { id: 'anonymous-native', name: 'Anonymous native',
      harness: 'antigravity', authMode: 'account', command, createdAt: '', updatedAt: '' },
    cwd, workspaceId: 'synthetic-native-probe', baseEnv: env });
    assert.equal(runtime.executable.sha256, BASELINE_SHA256);
    const sandbox = nativeProbeSandbox(root, originalHome, repo);
    stage = 'sandbox-positive-controls';
    // Same sandbox must demonstrably reject network, shared-home/repo reads and external writes.
    const control = spawnSync('/usr/bin/sandbox-exec', ['-p', sandbox, process.execPath, '-e',
      'const fs=require("fs");const net=require("net");const denied=e=>["EPERM","EACCES"].includes(e.code);'
      + 'for(const file of process.argv.slice(1,3)){try{fs.readdirSync(file);process.exit(2)}catch(e){if(!denied(e))process.exit(6)}}'
      + 'try{fs.writeFileSync(process.argv[3],"not-permitted");process.exit(3)}catch(e){if(!denied(e))process.exit(7)}'
      + 'const s=net.createServer();s.on("error",()=>process.exit(8));s.listen(0,"127.0.0.1",()=>{s.close();'
      + 'let left=2;for(const host of ["127.0.0.1","192.0.2.1"]){const c=net.connect(9,host);'
      + 'c.on("error",e=>{if(!denied(e))process.exit(9);if(--left===0)process.exit(0)});c.on("connect",()=>process.exit(4));}});'
      + 'setTimeout(()=>process.exit(5),2000);', originalHome, repo, path.join('/tmp', path.basename(root) + '-forbidden')],
    { cwd, env, timeout: 5_000, stdio: 'ignore' });
    assert.equal(control.status, 0, 'Probe sandbox positive control failed');
    report.sandboxControls = { outboundNetworkDenied: true, loopbackBindAllowed: true,
      sharedHomeReadDenied: true, repositoryReadDenied: true, outsideWriteDenied: true };
    await verifyAntigravityExecutable(runtime.executable);
    stage = 'native-version';
    await probeNativeVersion(runtime.command, cwd, runtime.env, sandbox);
    await verifyAntigravityExecutable(runtime.executable);
    assert.deepEqual(await fs.readdir(home), [], 'Passive version changed disposable HOME');
    report.passiveVersion = { version: '1.5.9', executableUnchanged: true, emptyHomeUnchanged: true };
    const token = crypto.randomUUID();
    stage = 'anonymous-acp';
    await fs.writeFile(path.join(root, 'native.log'), '', { mode: 0o600 });
    const args = [...runtime.args, '--gemini-dir=.gemini', '--app-data-dir=antigravity-cli', `--log-file=${path.join(root, 'native.log')}`];
    report.anonymousAcp = await runAnonymousProbeProcess(runtime.command, args, cwd,
      { ...runtime.env, [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token }, token, sandbox);
    await verifyAntigravityExecutable(runtime.executable);
    assert.equal(await digest(source), BASELINE_SHA256, 'Retained source executable changed');
    report.executableUnchanged = true;
    report.updateAcceptance = { suppressionEnvForced: true, updaterBranchPositiveControl: false,
      stableVendorContract: false, acceptanceGatePassed: false };
    report.passed = true;
  } catch {
    report.passed = false;
    report.failedStage = stage;
    throw new Error('Anonymous native probe acceptance failed');
  } finally {
    await fs.writeFile(path.join(root, 'report.json'), JSON.stringify({ ...report, finishedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
    process.stdout.write(`Private scratch evidence: ${root}\n`);
  }
}

main().catch(() => { process.stderr.write('Antigravity anonymous native probe failed; review private scratch evidence.\n'); process.exitCode = 1; });
