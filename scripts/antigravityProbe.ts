import assert from 'assert/strict';
import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import { setTimeout as delay } from 'timers/promises';
import { AntigravityAcpClient, AntigravityRpcError, antigravityRecord } from '../src/services/backends/antigravityProtocol';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';

/** These are the only native RPC methods the anonymous probe may send. */
export async function inspectAnonymousAntigravity(client: AntigravityAcpClient, cwd: string) {
  const unsubscribe = client.subscribe(() => { throw new Error('Unexpected native anonymous activity'); });
  try {
    const init = antigravityRecord(await client.request('initialize', { protocolVersion: 1,
      clientInfo: { name: 'agent-cockpit-anonymous-probe', version: '1' },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    }, 20_000));
    assert.equal(init.protocolVersion, 1, 'Native ACP protocol mismatch');
    assert.equal(antigravityRecord(init.agentInfo).version, '1.5.9', 'Native ACP version mismatch');
    const missingAuth: string[] = [];
    for (const method of ['session/new', 'session/list']) {
      try { await client.request(method, { cwd, ...(method === 'session/new' ? { mcpServers: [] } : {}) }, 20_000); }
      catch (error) {
        assert.ok(error instanceof AntigravityRpcError && error.code === -32000 && error.message === 'Authentication required',
          'Native anonymous session did not fail with expected missing-auth result');
        missingAuth.push(method);
        continue;
      }
      throw new Error('Native anonymous session unexpectedly succeeded');
    }
    const capabilities = antigravityRecord(init.agentCapabilities);
    const prompt = antigravityRecord(capabilities.promptCapabilities);
    const sessions = antigravityRecord(capabilities.sessionCapabilities);
    return { protocolVersion: 1, cliVersion: '1.5.9', missingAuth,
      capabilitiesAdvertisedOnly: { image: prompt.image === true, audio: prompt.audio === true,
        embeddedContext: prompt.embeddedContext === true, loadSession: capabilities.loadSession === true,
        list: sessions.list !== undefined, resume: sessions.resume !== undefined, close: sessions.close !== undefined } };
  } finally { unsubscribe(); }
}

/** Bounded native root exit; a timeout is never reported as successful cleanup. */
export async function awaitProbeExit(child: ChildProcess, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (child.exitCode === null && child.signalCode === null) {
    assert.ok(Date.now() < deadline, 'Native probe root exit deadline exceeded');
    await delay(20);
  }
}

export function nativeProbeSandbox(root: string, home: string, repo: string): string {
  // JSON string quoting also supplies literal SBPL paths; no shell is involved.
  return `(version 1) (allow default)
    (deny network*)
    (allow network-bind (local ip "localhost:*"))
    (allow network-inbound (local ip "localhost:*"))
    (deny file-write* (require-not (subpath ${JSON.stringify(root)})))
    (deny file-read* (subpath ${JSON.stringify(home)}) (subpath ${JSON.stringify(repo)}))
    (deny mach-lookup (global-name "com.apple.securityd") (global-name "com.apple.secd"))`;
}

export async function probeNativeVersion(command: string, cwd: string, env: NodeJS.ProcessEnv, sandbox: string): Promise<void> {
  const token = crypto.randomUUID();
  const child = spawn('/usr/bin/sandbox-exec', ['-p', sandbox, command, '--version'], {
    cwd, env: { ...env, [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token }, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const scope = new AntigravityProcessScope(child, token); scope.watch();
  let output = ''; let invalid = false;
  child.on('error', () => { invalid = true; });
  child.stdout!.on('data', (chunk: Buffer) => { if (Buffer.byteLength(output) + chunk.length > 64 * 1024) invalid = true; else output += chunk.toString('utf8'); });
  child.stderr!.on('data', (chunk: Buffer) => { if (chunk.length) invalid = true; });
  try {
    await awaitProbeExit(child, 10_000);
    await scope.stop();
    assert.ok(!invalid && child.exitCode === 0 && output.trim() === '1.5.9', 'Native version check failed');
  } finally { await scope.stop(); }
}

export async function runAnonymousProbeProcess(command: string, args: string[], cwd: string,
  env: NodeJS.ProcessEnv, token: string, sandbox: string) {
  const child = spawn('/usr/bin/sandbox-exec', ['-p', sandbox, command, ...args], {
    cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const scope = new AntigravityProcessScope(child, token);
  scope.watch();
  let forcedTermination = false;
  const client = new AntigravityAcpClient(child, async () => {
    if (child.stdin?.writable) child.stdin.end();
    try { await awaitProbeExit(child, 2_000); } catch { forcedTermination = true; }
    await scope.stop();
  });
  let unexpected = false;
  client.subscribe(() => { unexpected = true; throw new Error('Unexpected native anonymous activity'); });
  try {
    const result = await inspectAnonymousAntigravity(client, cwd);
    assert.equal(client.isClosed, false, 'Native transport retired before EOF');
    client.endInput();
    await awaitProbeExit(child);
    const closing = await client.closed;
    await client.close();
    assert.ok(['Antigravity ACP stdout ended', 'Antigravity ACP stdout closed',
      'Antigravity ACP process exited', 'Antigravity ACP process closed'].includes(closing.message), 'Native transport failed during EOF');
    assert.equal(forcedTermination, false, 'Native EOF required forced termination');
    assert.equal(unexpected, false, 'Native anonymous process emitted unexpected activity');
    assert.equal(child.exitCode, 0, 'Native ACP did not exit cleanly after EOF');
    return { ...result, cleanup: { rootExited: true, ownedScopeDrained: true }, diagnostics: client.diagnostics };
  } finally {
    await client.close();
    await awaitProbeExit(child);
  }
}
