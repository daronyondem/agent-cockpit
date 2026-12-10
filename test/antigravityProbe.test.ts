import { inspectAnonymousAntigravity, nativeProbeSandbox } from '../scripts/antigravityProbe';
import { AntigravityRpcError, type AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { AntigravityAcpClient as NativeClient } from '../src/services/backends/antigravityProtocol';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';

function client(failure: unknown = new AntigravityRpcError('Authentication required', -32000), version = '1.5.9', protocol = 1) {
  const request = jest.fn(async (method: string) => {
    if (method === 'initialize') return { protocolVersion: protocol, agentInfo: { version },
      agentCapabilities: { promptCapabilities: { image: true }, sessionCapabilities: { resume: {} } } };
    if (failure) throw failure;
    return { sessionId: 'unexpected' };
  });
  return { request, native: { request, subscribe: jest.fn(() => jest.fn()) } as unknown as AntigravityAcpClient };
}

test('anonymous probe sends only initialize/new/list, no authenticate, prompt, tool or filesystem request', async () => {
  const fixture = client();
  const result = await inspectAnonymousAntigravity(fixture.native, '/synthetic');
  expect(fixture.request.mock.calls.map(([method]) => method)).toEqual(['initialize', 'session/new', 'session/list']);
  expect(fixture.request).toHaveBeenCalledWith('session/new', { cwd: '/synthetic', mcpServers: [] }, 20_000);
  expect(result).toMatchObject({ cliVersion: '1.5.9', missingAuth: ['session/new', 'session/list'] });
});

test.each([new Error('private transport failure'), new AntigravityRpcError('Authentication required', -32603),
  new AntigravityRpcError('private quota error', -32000), null])('rejects unexpected result instead of certifying missing auth (%#)', async failure => {
  const fixture = client(failure);
  await expect(inspectAnonymousAntigravity(fixture.native, '/synthetic')).rejects.toThrow(/Native anonymous session/);
  expect(fixture.request).toHaveBeenCalledTimes(2);
});

test.each([['1.5.10', 1], ['1.5.9', 2]] as const)('rejects unreviewed native version/protocol %s/%s', async (version, protocol) => {
  const fixture = client(undefined, version, protocol);
  await expect(inspectAnonymousAntigravity(fixture.native, '/synthetic')).rejects.toThrow(/mismatch/);
  expect(fixture.request).toHaveBeenCalledTimes(1);
});

test('sandbox profile keeps paths literal and denies all outbound network/shared reads/outside writes', () => {
  const value = nativeProbeSandbox('/private/tmp/root spaced', '/Users/example "quoted"', '/Users/example/repo');
  expect(value).toContain('(deny network*)'); expect(value).toContain('(require-not (subpath "/private/tmp/root spaced"))');
  expect(value).toContain('(allow network-bind (local ip "localhost:*"))');
  expect(value).not.toContain('(allow network-outbound');
  expect(value).toContain(JSON.stringify('/Users/example "quoted"'));
  expect(value).toContain('(deny mach-lookup');
});

test('real transport rejects unsolicited tool updates instead of silently certifying anonymous work', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const cleanup = jest.fn(async () => {});
  const native = new NativeClient(child as unknown as ChildProcess, cleanup);
  child.stdin.on('data', (chunk: Buffer) => {
    const message = JSON.parse(chunk.toString()) as { id: number; method: string };
    queueMicrotask(() => {
      child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'tool_call', title: 'private activity' } } }) + '\n');
      child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: 1, agentInfo: { version: '1.5.9' } } }) + '\n');
    });
  });
  await expect(inspectAnonymousAntigravity(native, '/synthetic')).rejects.toThrow('Antigravity ACP listener failed');
  await native.close(); expect(cleanup).toHaveBeenCalledTimes(1);
});

test('capability report excludes unknown native payloads rather than copying them', async () => {
  const fixture = client();
  fixture.request.mockImplementation(async method => {
    if (method === 'initialize') return { protocolVersion: 1, agentInfo: { version: '1.5.9' }, agentCapabilities: {
      promptCapabilities: { image: true, private: 'secret sentinel' }, sessionCapabilities: { resume: { private: 'secret sentinel' } } } };
    throw new AntigravityRpcError('Authentication required', -32000);
  });
  expect(JSON.stringify(await inspectAnonymousAntigravity(fixture.native, '/synthetic'))).not.toContain('secret sentinel');
});

test.each(['graceful', 'late-tool', 'late-malformed', 'post-exit-partial', 'cleanup-failure'])('probe process boundary rejects late EOF errors (%s)', async outcome => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    exitCode: null as number | null, signalCode: null as NodeJS.Signals | null, pid: 12345 });
  const stop = jest.fn(async () => { if (outcome === 'cleanup-failure') throw new Error('fixture cleanup rejected'); });
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()) as { id: number; method: string };
    queueMicrotask(() => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id,
      ...(request.method === 'initialize' ? { result: { protocolVersion: 1, agentInfo: { version: '1.5.9' } } }
        : { error: { code: -32000, message: 'Authentication required' } }),
    }) + '\n'));
  });
  child.stdin.once('finish', () => setTimeout(() => {
    if (outcome === 'late-tool') child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'tool_call' } } }) + '\n');
    if (outcome === 'late-malformed') child.stdout.write('private malformed frame\n');
    child.exitCode = 0; child.emit('exit', 0);
    if (outcome === 'post-exit-partial') child.stdout.write('{"jsonrpc":"2.0"');
    child.stdout.end();
  }, 30));
  let run!: typeof import('../scripts/antigravityProbe').runAnonymousProbeProcess;
  try {
    jest.isolateModules(() => {
      jest.doMock('child_process', () => ({ ...jest.requireActual('child_process'), spawn: () => child }));
      jest.doMock('../src/services/backends/antigravityProcess', () => ({ AntigravityProcessScope: class { watch() {} stop = stop; } }));
      run = require('../scripts/antigravityProbe').runAnonymousProbeProcess;
    });
    const result = run('/synthetic', [], '/synthetic', {}, 'fixture-token', 'sandbox');
    if (outcome === 'graceful') await expect(result).resolves.toMatchObject({ cleanup: { rootExited: true, ownedScopeDrained: true } });
    else await expect(result).rejects.toThrow(outcome === 'cleanup-failure' ? 'fixture cleanup rejected' : 'Native transport failed during EOF');
    expect(stop).toHaveBeenCalledTimes(1);
  } finally { jest.dontMock('child_process'); jest.dontMock('../src/services/backends/antigravityProcess'); jest.resetModules(); }
});
