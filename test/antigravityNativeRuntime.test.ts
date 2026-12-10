import { execFile, spawn, type ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import path from 'path';
import { PassThrough } from 'stream';
import type { AntigravityProcessIdentity, AntigravityRuntimeCandidate, AntigravityRpcMessage } from '../src/types';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { AntigravityNativeRuntime, startAntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import { ANTIGRAVITY_PROCESS_SCOPE_ENV, AntigravityProcessScope } from '../src/services/backends/antigravityProcess';
import { verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';

jest.mock('child_process', () => ({ spawn: jest.fn(), execFile: jest.fn() }));
jest.mock('../src/services/backends/antigravityMacProcess', () => ({ antigravityMacInspector: jest.fn() }));
jest.mock('../src/services/backends/antigravityNativeHelper', () => ({ resolveAntigravityNativeHelper: jest.fn() }));
jest.mock('../src/services/backends/antigravityRuntime', () => ({ verifyAntigravityExecutable: jest.fn() }));
jest.mock('../src/services/backends/antigravityProcess', () => ({
  ANTIGRAVITY_PROCESS_SCOPE_ENV: 'AGENT_COCKPIT_ANTIGRAVITY_SCOPE', AntigravityProcessScope: jest.fn(),
}));

const SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
const candidate = (): AntigravityRuntimeCandidate => ({ command: '/retained/native agy', args: ['acp', '--stdio'],
  cwd: '/synthetic workspace', env: { HOME: '/shared auth', SNOWFLAKE_HOME: '/shared snowflake',
    AGY_CLI_DISABLE_AUTO_UPDATE: 'false', [ANTIGRAVITY_PROCESS_SCOPE_ENV]: 'profile-supplied-marker' },
  executable: { path: '/retained/native agy', sha256: SHA256, identity: 'synthetic-identity' },
  fingerprint: 'synthetic-fingerprint', launchPolicy: 'blocked-unverified-update-policy' });
const helper = { path: '/packaged/helper', sha256: '1'.repeat(64), identity: 'helper-identity' };
const config = () => [
  { id: 'model', type: 'select', currentValue: 'native-model', options: [{ value: 'native-model', name: 'Native model' }] },
  { id: 'thought_level', type: 'select', currentValue: 'high', options: [{ value: 'high', name: 'High' }, { value: 'low', name: 'Low' }] },
  { id: 'mode', type: 'select', currentValue: 'default', options: [{ value: 'default', name: 'Default' }] },
];
const init = () => ({ protocolVersion: 1, agentInfo: { version: '1.5.9' },
  agentCapabilities: { _meta: { antigravity: { systemPrompt: { append: true } } } }, authMethods: [{ private: 'not-auth-evidence' }] });
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const flush = async () => { for (let index = 0; index < 30; index++) await Promise.resolve(); };

function fixture() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    pid: 32100, exitCode: null as number | null, signalCode: null as string | null });
  const requests: AntigravityRpcMessage[] = [];
  const closeChild = () => { child.exitCode = 0; child.emit('exit', 0, null); child.emit('close', 0, null); };
  const stop = jest.fn(async () => { closeChild(); });
  const watch = jest.fn();
  const observeRoot = jest.fn(async () => {});
  const respond = (request: AntigravityRpcMessage, result: unknown, suffix = '') => {
    child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\n' + suffix);
  };
  const update = (sessionUpdate: string, detail: object = {}, sessionId = 'native') => JSON.stringify({
    jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate, ...detail } },
  }) + '\n';
  let onRequest = (request: AntigravityRpcMessage) => {
    if (request.method === 'initialize') respond(request, init());
    if (request.method === 'session/new' || request.method === 'session/resume') respond(request, { sessionId: 'native', configOptions: config() });
    if (request.method === 'session/set_config_option') {
      const options = config().map(option => ({ ...option, currentValue: option.id === request.params?.configId ? String(request.params.value) : option.currentValue }));
      respond(request, { configOptions: options }, update('config_option_update', { configOptions: options }));
    }
  };
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()) as AntigravityRpcMessage;
    requests.push(request);
    if (request.method) queueMicrotask(() => onRequest(request));
  });
  jest.mocked(spawn).mockReturnValue(child as unknown as ChildProcess);
  jest.mocked(AntigravityProcessScope).mockImplementation(() => ({ watch, stop, observeRoot }) as unknown as AntigravityProcessScope);
  return { child, requests, closeChild, stop, watch, observeRoot, respond, update,
    setHandler: (handler: typeof onRequest) => { onRequest = handler; } };
}

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!, arch = Object.getOwnPropertyDescriptor(process, 'arch')!;
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(process, 'platform', { value: 'darwin' }); Object.defineProperty(process, 'arch', { value: 'arm64' });
  jest.mocked(resolveAntigravityNativeHelper).mockResolvedValue(helper);
  jest.mocked(verifyAntigravityExecutable).mockResolvedValue(undefined);
  jest.mocked(antigravityMacInspector).mockReturnValue({ snapshot: jest.fn(), signal: jest.fn() });
});
afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(process, 'platform', platform); Object.defineProperty(process, 'arch', arch);
});

test.each([undefined, false, true])('retains only explicitly advertised native image capability (%s)', async image => {
  const value = fixture();
  value.setHandler(request => {
    if (request.method === 'initialize') value.respond(request, { ...init(), agentCapabilities: {
      ...init().agentCapabilities, promptCapabilities: { image },
    } });
  });
  const runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  try { expect(runtime.nativeImage).toBe(image === true); } finally { await runtime.close(); }
});

test('pins the release helper and reviewed executable before direct spawn and synchronous ownership', async () => {
  const value = fixture(), options = candidate();
  const own = jest.fn((runtime: AntigravityNativeRuntime) => {
    expect(runtime.client).toBeDefined(); expect(value.requests).toEqual([]); expect(value.watch).toHaveBeenCalledTimes(1);
  });
  const runtime = await startAntigravityNativeRuntime(options, new AbortController().signal, own);
  try {
    expect(own).toHaveBeenCalledWith(runtime); expect(runtime.version).toBe('1.5.9');
    expect(resolveAntigravityNativeHelper).toHaveBeenCalledWith(path.resolve(__dirname, '..'));
    expect(antigravityMacInspector).toHaveBeenCalledWith(helper);
    expect(verifyAntigravityExecutable).toHaveBeenNthCalledWith(1, helper);
    expect(verifyAntigravityExecutable).toHaveBeenNthCalledWith(2, options.executable);
    expect(jest.mocked(verifyAntigravityExecutable).mock.invocationCallOrder[1]).toBeLessThan(jest.mocked(spawn).mock.invocationCallOrder[0]);
    const spawnOptions = jest.mocked(spawn).mock.calls[0][2];
    expect(spawn).toHaveBeenCalledWith(options.command, options.args, expect.objectContaining({ cwd: options.cwd,
      shell: false, detached: true, stdio: ['pipe', 'pipe', 'pipe'] }));
    expect(spawnOptions?.env).toMatchObject({ HOME: '/shared auth', SNOWFLAKE_HOME: '/shared snowflake', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' });
    expect(spawnOptions?.env?.[ANTIGRAVITY_PROCESS_SCOPE_ENV]).toMatch(/^[a-f0-9-]{36}$/);
    expect(spawnOptions?.env?.[ANTIGRAVITY_PROCESS_SCOPE_ENV]).not.toBe(options.env[ANTIGRAVITY_PROCESS_SCOPE_ENV]);
    expect(AntigravityProcessScope).toHaveBeenCalledWith(value.child, spawnOptions?.env?.[ANTIGRAVITY_PROCESS_SCOPE_ENV], expect.any(Object));
    expect(value.watch).toHaveBeenCalledTimes(1);
    expect(value.observeRoot).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(value.requests).toEqual([{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1,
      clientInfo: { name: 'agent-cockpit', version: '1' },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } } } }]);
    expect(runtime.session).toBeUndefined();
  } finally { await runtime.close(); }
});

test.each(['linux', 'win32', 'darwin-x64', 'path'])('unsupported launch rejects before helper or spawn (%s)', async kind => {
  fixture(); const options = candidate(), own = jest.fn();
  if (kind === 'linux' || kind === 'win32') Object.defineProperty(process, 'platform', { value: kind });
  if (kind === 'darwin-x64') Object.defineProperty(process, 'arch', { value: 'x64' });
  const changed = kind === 'path' ? { ...options, command: '/other activation' } : options;
  await expect(startAntigravityNativeRuntime(changed, new AbortController().signal, own)).rejects.toThrow('unavailable');
  expect(spawn).not.toHaveBeenCalled(); expect(resolveAntigravityNativeHelper).not.toHaveBeenCalled(); expect(own).not.toHaveBeenCalled();
});

test('admits updated standalone binaries with new digests and records dynamic ACP agentInfo.version', async () => {
  const value = fixture();
  value.setHandler(request => {
    const result = init();
    result.agentInfo.version = '1.5.28';
    value.respond(request, result);
  });
  const updated = { ...candidate(), executable: { ...candidate().executable, sha256: 'a'.repeat(64) } };
  const runtime = await startAntigravityNativeRuntime(updated, new AbortController().signal, () => {});
  try {
    expect(runtime.version).toBe('1.5.28');
  } finally {
    await runtime.close();
  }
});

test.each(['helper', 'pin', 'early-abort', 'late-preflight-abort'])('failed preparation never launches an alternative (%s)', async kind => {
  fixture(); const abort = new AbortController();
  if (kind === 'helper') jest.mocked(resolveAntigravityNativeHelper).mockRejectedValueOnce(new Error('helper unavailable'));
  if (kind === 'pin') jest.mocked(verifyAntigravityExecutable).mockRejectedValueOnce(new Error('pin changed'));
  if (kind === 'early-abort') abort.abort();
  if (kind === 'late-preflight-abort') jest.mocked(verifyAntigravityExecutable).mockImplementationOnce(async () => { abort.abort(); });
  await expect(startAntigravityNativeRuntime(candidate(), abort.signal, jest.fn())).rejects.toThrow();
  expect(spawn).not.toHaveBeenCalled();
});

test.each(['version', 'protocol', 'append', 'reverse', 'prose', 'spawn-error'])('initialization fails closed and drains (%s)', async kind => {
  const value = fixture();
  value.setHandler(request => {
    const result = init();
    if (kind === 'version') result.agentInfo.version = 'invalid-version';
    if (kind === 'protocol') result.protocolVersion = 2;
    if (kind === 'append') result.agentCapabilities._meta.antigravity.systemPrompt.append = false;
    if (kind === 'reverse') value.child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 'callback', method: 'fs/read_text_file', params: {} }) + '\n');
    if (kind === 'prose') value.child.stdout.write(value.update('agent_message_chunk'));
    if (kind === 'spawn-error') { value.child.emit('error', new Error('private native failure')); return; }
    value.respond(request, result);
  });
  let owned: AntigravityNativeRuntime | undefined;
  await expect(startAntigravityNativeRuntime(candidate(), new AbortController().signal, runtime => { owned = runtime; }))
    .rejects.toThrow('native startup failed');
  expect(owned?.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
  expect(value.requests.filter(request => request.method)).toHaveLength(1);
});

test('synchronous spawn failure exposes neither candidate secrets nor an unowned runtime', async () => {
  fixture(); const own = jest.fn();
  jest.mocked(spawn).mockImplementationOnce(() => { throw new Error('private candidate environment'); });
  await expect(startAntigravityNativeRuntime(candidate(), new AbortController().signal, own)).rejects.toThrow('native startup failed');
  expect(own).not.toHaveBeenCalled(); expect(AntigravityProcessScope).not.toHaveBeenCalled(); expect(spawn).toHaveBeenCalledTimes(1);
});

test.each(['own-throws', 'own-aborts', 'inflight-aborts'])('owned startup cancellation drains even before initialize completes (%s)', async kind => {
  const value = fixture(), abort = new AbortController(); let owned: AntigravityNativeRuntime | undefined;
  if (kind === 'inflight-aborts') value.setHandler(() => { abort.abort(); });
  await expect(startAntigravityNativeRuntime(candidate(), abort.signal, runtime => {
    owned = runtime;
    if (kind === 'own-throws') throw new Error('owner refused');
    if (kind === 'own-aborts') abort.abort();
  })).rejects.toThrow();
  expect(owned?.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
  expect(value.requests).toHaveLength(kind === 'inflight-aborts' ? 1 : 0);
});

test.each([undefined, 'native'])('prepares one history-free session with eager MCP and append (%s)', async savedSessionId => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  const mcpServers = [{ name: 'cockpit-memory', command: process.execPath, args: ['/synthetic/memory.cjs'], env: [{ name: 'TOKEN', value: 'private' }] }];
  try {
    expect(() => runtime.activate(() => {})).toThrow('ownership is unavailable');
    await runtime.prepare({ savedSessionId, mcpServers, instructionAppend: 'current instructions' });
    expect(runtime.session?.sessionId).toBe('native');
    expect(value.requests[1]).toMatchObject({ method: savedSessionId ? 'session/resume' : 'session/new', params: { cwd: candidate().cwd,
      mcpServers, ...(savedSessionId ? { sessionId: savedSessionId } : {}),
      _meta: { antigravity: { systemPrompt: { append: 'current instructions' }, eagerMcpServers: ['cockpit-memory'], forceAllToolsEager: true } } } });
    await expect(runtime.prepare({})).rejects.toThrow('unavailable'); expect(value.requests).toHaveLength(2);
  } finally { await runtime.close(); }
});

test('guards the result-to-prepare continuation gap and never replaces a mismatched saved identity', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  value.setHandler(request => value.respond(request, { sessionId: 'foreign', configOptions: config() }, value.update('agent_message_chunk')));
  await expect(runtime.prepare({ savedSessionId: 'native' })).rejects.toThrow('preparation failed');
  expect(runtime.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
  expect(value.requests.map(request => request.method)).toEqual(['initialize', 'session/resume']);
});

test.each(['metadata', 'foreign-microtask', 'prose-microtask', 'foreign-burst'])('new session retains the permanent guard across helper completion (%s)', async kind => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  value.setHandler(request => {
    value.respond(request, { sessionId: 'native', configOptions: config() }, kind === 'foreign-burst'
      ? value.update('usage_update', {}, 'foreign') : value.update('usage_update'));
    if (kind === 'foreign-microtask') queueMicrotask(() => value.child.stdout.write(value.update('usage_update', {}, 'foreign')));
    if (kind === 'prose-microtask') queueMicrotask(() => value.child.stdout.write(value.update('agent_message_chunk')));
  });
  if (kind === 'metadata') {
    try { await runtime.prepare({}); expect(runtime.session?.sessionId).toBe('native'); expect(runtime.isClosed).toBe(false); }
    finally { await runtime.close(); }
  } else {
    await expect(runtime.prepare({})).rejects.toThrow();
    expect(runtime.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
  }
});

test('unobserved new-session metadata in the continuation gap must match the confirmed result identity', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  value.setHandler(request => {
    value.respond(request, { sessionId: 'native', configOptions: config() });
    queueMicrotask(() => value.child.stdout.write(value.update('usage_update', {}, 'foreign')));
  });
  await expect(runtime.prepare({})).rejects.toThrow('preparation');
  expect(runtime.isClosed).toBe(true); expect(runtime.session).toBeUndefined();
});

test('preparation prevents overlapping preparation and activation until its owned result completes', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  let pending: AntigravityRpcMessage | undefined;
  value.setHandler(request => { pending = request; });
  try {
    const opening = runtime.prepare({});
    await expect(runtime.prepare({})).rejects.toThrow('preparation is unavailable');
    expect(() => runtime.activate(() => {})).toThrow('ownership is unavailable');
    value.respond(pending!, { sessionId: 'native', configOptions: config() });
    await opening;
    const remove = runtime.activate(() => {});
    await expect(runtime.prepare({})).rejects.toThrow('preparation is unavailable');
    remove();
  } finally { await runtime.close(); }
});

test.each(['agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'unknown', 'foreign', 'reverse', 'config', 'flood'])('idle activity remains guarded (%s)', async kind => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  await runtime.prepare({});
  if (kind === 'reverse') value.child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 'callback', method: 'session/request_permission', params: {} }) + '\n');
  else if (kind === 'config') value.child.stdout.write(value.update('config_option_update', { configOptions: config().map(option => option.id === 'mode'
    ? { ...option, currentValue: 'auto', options: [{ value: 'auto', name: 'Auto' }] } : option) }));
  else if (kind === 'flood') value.child.stdout.write(value.update('usage_update').repeat(1001));
  else value.child.stdout.write(value.update(kind === 'foreign' ? 'usage_update' : kind, {}, kind === 'foreign' ? 'foreign' : 'native'));
  expect(runtime.isClosed).toBe(true); await runtime.close(); expect(value.stop).toHaveBeenCalledTimes(1);
});

test('configuration owns mutation sealing while permanent guard retains confirmed selections', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  try {
    await runtime.prepare({});
    await expect(runtime.configure({ effort: 'low' })).resolves.toBe('native-model');
    expect(runtime.isClosed).toBe(false); expect(runtime.session?.configOptions.find(option => option.id === 'thought_level')?.currentValue).toBe('low');
    const remove = runtime.activate(() => {}); remove();
  } finally { await runtime.close(); }
});

test.each(['same', 'changed-effort', 'changed-model'])('post-result metadata stays sealed across preparation continuation (%s)', async kind => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  value.setHandler(request => {
    value.respond(request, { sessionId: 'native', configOptions: config() });
    queueMicrotask(() => value.child.stdout.write(value.update('config_option_update', { configOptions: config().map(option => {
      if (kind === 'changed-effort' && option.id === 'thought_level') return { ...option, currentValue: 'low' };
      if (kind === 'changed-model' && option.id === 'model') return { ...option, currentValue: 'other', options: [{ value: 'other', name: 'Other' }] };
      return option;
    }) })));
  });
  if (kind === 'same') {
    try { await runtime.prepare({}); expect(runtime.isClosed).toBe(false); expect(runtime.session?.defaults.thought_level).toBe('high'); }
    finally { await runtime.close(); }
  } else {
    await expect(runtime.prepare({})).rejects.toThrow('preparation');
    expect(runtime.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
  }
});

test.each(['idle', 'no-op-configure', 'configure-completion', 'after-deactivate'])('stored selection cannot drift outside actual mutation (%s)', async kind => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  await runtime.prepare({});
  const drift = () => value.child.stdout.write(value.update('config_option_update', {
    configOptions: config().map(option => ({ ...option, currentValue: option.id === 'thought_level' ? 'low' : option.currentValue })),
  }));
  if (kind === 'no-op-configure') {
    const configured = runtime.configure({}); queueMicrotask(drift);
    await expect(configured).rejects.toThrow();
  } else if (kind === 'configure-completion') {
    const configured = runtime.configure({ effort: 'low' });
    value.setHandler(request => {
      const selected = config().map(option => ({ ...option, currentValue: option.id === 'thought_level' ? 'low' : option.currentValue }));
      value.respond(request, { configOptions: selected });
      queueMicrotask(() => value.child.stdout.write(value.update('config_option_update', { configOptions: config() })));
    });
    await expect(configured).rejects.toThrow();
  } else {
    if (kind === 'after-deactivate') runtime.activate(() => {})();
    drift();
  }
  expect(runtime.isClosed).toBe(true); await runtime.close(); expect(value.stop).toHaveBeenCalledTimes(1);
});

test('same metadata and no-op configure retain selection without an RPC mutation', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  try {
    await runtime.prepare({});
    const configured = runtime.configure({});
    queueMicrotask(() => value.child.stdout.write(value.update('config_option_update', { configOptions: config() })));
    await expect(configured).resolves.toBe('native-model');
    expect(value.requests.map(request => request.method)).toEqual(['initialize', 'session/new']);
    expect(runtime.isClosed).toBe(false);
  } finally { await runtime.close(); }
});

test('pending configuration prevents activation or a second configuration and seals after selection', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  try {
    await runtime.prepare({}); let pending: AntigravityRpcMessage | undefined;
    value.setHandler(request => { pending = request; });
    const configured = runtime.configure({ effort: 'low' }); await tick();
    expect(() => runtime.activate(() => {})).toThrow('ownership is unavailable');
    await expect(runtime.configure({ effort: 'high' })).rejects.toThrow('configuration is unavailable');
    const selected = config().map(option => ({ ...option, currentValue: option.id === 'thought_level' ? 'low' : option.currentValue }));
    value.respond(pending!, { configOptions: selected });
    await expect(configured).resolves.toBe('native-model');
    value.child.stdout.write(value.update('config_option_update', { configOptions: selected }));
    expect(runtime.isClosed).toBe(false);
  } finally { await runtime.close(); }
});

test('turn observer claims reverse replies atomically and stale removal cannot clear a newer observer', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  try {
    await runtime.prepare({});
    const first = jest.fn((_message, reply) => { reply?.respond({ outcome: 'selected' }); return true; });
    const removeFirst = runtime.activate(first);
    expect(() => runtime.activate(() => {})).toThrow('ownership is unavailable');
    value.child.stdout.write(value.update('agent_message_chunk', { content: { type: 'text', text: 'fresh turn' } }));
    value.child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 'callback', method: 'session/request_permission', params: {} }) + '\n');
    expect(first).toHaveBeenCalledTimes(2); expect(value.requests.at(-1)).toMatchObject({ id: 'callback', result: { outcome: 'selected' } });
    removeFirst();
    const second = jest.fn(), removeSecond = runtime.activate(second);
    removeFirst(); value.child.stdout.write(value.update('agent_message_chunk'));
    expect(second).toHaveBeenCalledTimes(1); expect(runtime.isClosed).toBe(false);
    removeSecond(); value.child.stdout.write(value.update('agent_message_chunk'));
    expect(runtime.isClosed).toBe(true);
  } finally { await runtime.close(); }
});

test('deactivation invalidates pending native reply handles before returning to idle guard', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  try {
    await runtime.prepare({}); let answer: (() => boolean) | undefined;
    const remove = runtime.activate((_message, reply) => { answer = () => reply!.respond({ outcome: 'late' }); return true; });
    value.child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 'callback', method: 'session/request_permission', params: {} }) + '\n');
    remove(); expect(answer?.()).toBe(false);
    expect(value.requests.at(-1)).toMatchObject({ id: 'callback', error: { code: -32601 } });
    value.child.stdout.write(value.update('usage_update')); expect(runtime.isClosed).toBe(false);
  } finally { await runtime.close(); }
});

test('close waits for both process/pipe close and scope drain and returns the same promise', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  let drain!: () => void;
  value.stop.mockImplementation(() => new Promise<void>(resolve => { drain = resolve; }));
  const closing = runtime.close(), completed = jest.fn(); void closing.then(completed);
  expect(runtime.close()).toBe(closing); expect(runtime.isClosed).toBe(true);
  await tick(); expect(completed).not.toHaveBeenCalled();
  value.closeChild(); await tick(); expect(completed).not.toHaveBeenCalled();
  drain(); await closing; expect(completed).toHaveBeenCalledTimes(1); expect(value.stop).toHaveBeenCalledTimes(1);
});

test('successful scope stop is insufficient until the root and inherited pipes close', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  value.stop.mockImplementation(async () => {});
  const completed = jest.fn(), closing = runtime.close(); void closing.then(completed);
  await tick(); expect(completed).not.toHaveBeenCalled();
  value.child.emit('exit', 0, null); await tick(); expect(completed).not.toHaveBeenCalled();
  value.closeChild(); await closing; expect(completed).toHaveBeenCalledTimes(1);
});

test('scope cleanup rejection persists even if the root closes and repeated close never retries signals', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  value.stop.mockImplementation(async () => { value.closeChild(); throw new Error('private inspector details'); });
  const closing = runtime.close();
  await expect(closing).rejects.toThrow('native runtime cleanup failed');
  expect(runtime.close()).toBe(closing); await expect(runtime.close()).rejects.toThrow('native runtime cleanup failed');
  expect(value.stop).toHaveBeenCalledTimes(1);
});

test('startup cleanup failure is not replaced with an apparent cancellation success', async () => {
  const value = fixture(), abort = new AbortController(); let owned: AntigravityNativeRuntime | undefined;
  value.stop.mockImplementation(async () => { value.closeChild(); throw new Error('scope observation failed'); });
  await expect(startAntigravityNativeRuntime(candidate(), abort.signal, runtime => { owned = runtime; abort.abort(); }))
    .rejects.toThrow('native runtime cleanup failed');
  await expect(owned!.close()).rejects.toThrow('native runtime cleanup failed');
  expect(value.stop).toHaveBeenCalledTimes(1);
});

test('spawn error without a PID still awaits the native close event and reports startup failure', async () => {
  const value = fixture(); Object.assign(value.child, { pid: undefined });
  let owned: AntigravityNativeRuntime | undefined;
  value.setHandler(() => { value.child.emit('error', new Error('spawn failed')); });
  await expect(startAntigravityNativeRuntime(candidate(), new AbortController().signal, runtime => { owned = runtime; }))
    .rejects.toThrow('native startup failed');
  expect(value.stop).toHaveBeenCalledTimes(1); expect(owned?.isClosed).toBe(true);
});

test('missing pipe close rejects its bounded drain instead of authorizing reuse', async () => {
  const value = fixture(), runtime = await startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
  value.stop.mockImplementation(async () => {}); jest.useFakeTimers();
  const closing = runtime.close(), check = expect(closing).rejects.toThrow('native runtime cleanup failed');
  await jest.advanceTimersByTimeAsync(5_000); await check;
  expect(runtime.close()).toBe(closing); expect(runtime.isClosed).toBe(true);
});

describe('factory with real native process scope and injected inspector', () => {
  const nativeTest = process.getuid ? test : test.skip;
  function nativeFixture(first: Promise<AntigravityProcessIdentity[]>) {
    const value = fixture();
    const uid = process.getuid!();
    const identity: AntigravityProcessIdentity = { pid: value.child.pid, parent: process.pid, group: value.child.pid,
      uid, realUid: uid, started: '1794700000123456', startMicros: '1794700000123456', zombie: false, marked: false };
    const Scope = jest.requireActual<typeof import('../src/services/backends/antigravityProcess')>('../src/services/backends/antigravityProcess').AntigravityProcessScope;
    const snapshot = jest.fn().mockImplementationOnce(() => first).mockImplementation(async () => value.child.exitCode === null ? [identity] : []);
    const signal = jest.fn(async (_identity: AntigravityProcessIdentity, action: string) => {
      if (action === 'SIGSTOP') identity.stopped = true; else value.closeChild();
    });
    (execFile as unknown as jest.Mock).mockImplementation((_command, _args, _options, callback) => callback(null, { stdout: '' }));
    jest.mocked(antigravityMacInspector).mockReturnValue({ snapshot, signal });
    let scope!: AntigravityProcessScope;
    jest.mocked(AntigravityProcessScope).mockImplementation((child, token, inspector) => {
      scope = new Scope(child, token, inspector); return scope;
    });
    return { ...value, identity, snapshot, signal, scope: () => scope };
  }

  nativeTest('delayed initial observation gates initialize without ps or raw signals', async () => {
    let release!: (rows: AntigravityProcessIdentity[]) => void;
    const value = nativeFixture(new Promise(resolve => { release = resolve; }));
    const kill = jest.spyOn(process, 'kill');
    try {
      let owned = false;
      const starting = startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => { owned = true; });
      await flush();
      expect(owned).toBe(true); expect(value.requests).toEqual([]); expect(value.scope().hasObserved(value.identity.pid)).toBe(false);
      expect(execFile).not.toHaveBeenCalled(); expect(kill).not.toHaveBeenCalled();
      release([value.identity]);
      const runtime = await starting;
      expect(value.scope().hasObserved(value.identity.pid)).toBe(true); expect(value.requests[0].method).toBe('initialize');
      await runtime.close(); expect(value.signal).toHaveBeenCalledWith(value.identity, 'SIGKILL'); expect(kill).not.toHaveBeenCalled();
    } finally { kill.mockRestore(); }
  });

  nativeTest.each(['own-throws', 'own-aborts'])('early callback failure still captures before checked drain (%s)', async kind => {
    jest.useFakeTimers(); let release!: (rows: AntigravityProcessIdentity[]) => void;
    const value = nativeFixture(new Promise(resolve => { release = resolve; }));
    const abort = new AbortController(), kill = jest.spyOn(process, 'kill');
    try {
      const starting = startAntigravityNativeRuntime(candidate(), abort.signal, () => {
        if (kind === 'own-aborts') abort.abort(); else throw new Error('owner refused');
      });
      const check = expect(starting).rejects.toThrow(kind === 'own-aborts' ? 'startup cancelled' : 'native startup failed');
      await flush(); expect(value.requests).toEqual([]); expect(value.signal).not.toHaveBeenCalled();
      release([value.identity]); await jest.advanceTimersByTimeAsync(150); await check;
      expect(value.signal).toHaveBeenCalledWith(value.identity, 'SIGKILL'); expect(kill).not.toHaveBeenCalled();
    } finally { kill.mockRestore(); }
  });

  nativeTest('abort while waiting for root capture waits for the owned observation before checked cleanup', async () => {
    jest.useFakeTimers(); let release!: (rows: AntigravityProcessIdentity[]) => void;
    const value = nativeFixture(new Promise(resolve => { release = resolve; }));
    const abort = new AbortController(); let owned: AntigravityNativeRuntime | undefined;
    const kill = jest.spyOn(process, 'kill');
    try {
      const starting = startAntigravityNativeRuntime(candidate(), abort.signal, runtime => { owned = runtime; });
      const check = expect(starting).rejects.toThrow('startup cancelled');
      await flush(); abort.abort(); await flush();
      expect(owned?.isClosed).toBe(true); expect(value.requests).toEqual([]); expect(value.signal).not.toHaveBeenCalled();
      release([value.identity]); await jest.advanceTimersByTimeAsync(150); await check;
      expect(value.signal).toHaveBeenCalledWith(value.identity, 'SIGKILL'); expect(kill).not.toHaveBeenCalled();
      await expect(owned!.close()).resolves.toBeUndefined();
    } finally { kill.mockRestore(); }
  });

  nativeTest.each(['failed', 'timed-out'])('unproved initial capture never initializes and retains failed cleanup (%s)', async kind => {
    jest.useFakeTimers(); let release!: (rows: AntigravityProcessIdentity[]) => void;
    let reject!: (error: Error) => void;
    const value = nativeFixture(new Promise((resolve, fail) => { release = resolve; reject = fail; }));
    let owned: AntigravityNativeRuntime | undefined;
    const kill = jest.spyOn(process, 'kill');
    try {
      const starting = startAntigravityNativeRuntime(candidate(), new AbortController().signal, runtime => { owned = runtime; });
      const check = expect(starting).rejects.toThrow('native runtime cleanup failed'); await flush();
      if (kind === 'failed') reject(new Error('native snapshot rejected'));
      else { await jest.advanceTimersByTimeAsync(1_000); release([value.identity]); }
      await jest.advanceTimersByTimeAsync(200); await check;
      expect(value.requests).toEqual([]); expect(kill).not.toHaveBeenCalled();
      await expect(owned!.close()).rejects.toThrow('native runtime cleanup failed');
    } finally { kill.mockRestore(); }
  });

  nativeTest('initial observation rejects absent root and retains the observation gap', async () => {
    const value = nativeFixture(Promise.resolve([]));
    const starting = startAntigravityNativeRuntime(candidate(), new AbortController().signal, () => {});
    const check = expect(starting).rejects.toThrow('native runtime cleanup failed');
    await flush(); value.closeChild(); await check;
    expect(value.requests).toEqual([]);
  });

  nativeTest.each(['effective-uid', 'real-uid', 'missing-start', 'zombie', 'not-detached', 'no-native-inspector'])('native root barrier never admits unchecked root metadata (%s)', async kind => {
    jest.useFakeTimers();
    const Scope = jest.requireActual<typeof import('../src/services/backends/antigravityProcess')>('../src/services/backends/antigravityProcess').AntigravityProcessScope;
    const uid = process.getuid!(), pid = 32100;
    const root: AntigravityProcessIdentity = { pid, parent: process.pid, group: pid, uid, realUid: uid,
      started: '1794700000123456', startMicros: '1794700000123456', zombie: false, marked: false };
    if (kind === 'effective-uid') root.uid++;
    if (kind === 'real-uid') root.realUid = uid + 1;
    if (kind === 'missing-start') root.startMicros = undefined;
    if (kind === 'zombie') root.zombie = true;
    if (kind === 'not-detached') root.group++;
    const snapshot = jest.fn(async () => [root]), signal = jest.fn(), kill = jest.spyOn(process, 'kill');
    try {
      const scope = new Scope({ pid, exitCode: null, signalCode: null }, '12345678-1234-4234-8234-123456789abc',
        kind === 'no-native-inspector' ? undefined : { snapshot, signal });
      await expect(scope.observeRoot()).rejects.toThrow('root observation');
      expect(execFile).not.toHaveBeenCalled(); expect(signal).not.toHaveBeenCalled(); expect(kill).not.toHaveBeenCalled();
      if (kind === 'no-native-inspector') expect(snapshot).not.toHaveBeenCalled();
    } finally { kill.mockRestore(); }
  });
});
