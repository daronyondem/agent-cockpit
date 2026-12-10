import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';
import { AntigravityAcpClient, AntigravityRpcError } from '../src/services/backends/antigravityProtocol';
import { configureAntigravitySession, guardAntigravitySessionPreparation, openAntigravitySession } from '../src/services/backends/antigravityContinuity';
import { probeAntigravityContinuityTurn } from '../scripts/antigravityContinuityProbe';

const catalog = () => [
  { id: 'model', type: 'select', currentValue: 'native-model', options: [{ value: 'native-model', name: 'Native model' }] },
  { id: 'thought_level', type: 'select', currentValue: 'high', options: [{ value: 'high', name: 'High' }] },
  { id: 'mode', type: 'select', currentValue: 'default', options: [{ value: 'default', name: 'Default' }] },
];

function fixture(kind = 'success') {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const cleanup = jest.fn(async () => { if (kind === 'cleanup') throw new Error('private account details'); });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, cleanup);
  const requests: Array<{ method: string; params: object }> = [];
  const update = (sessionId: string, sessionUpdate: string) => JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: {
    sessionId, update: { sessionUpdate, content: { type: 'text', text: 'historical private sentinel' } },
  } }) + '\n';
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()); requests.push(request);
    const configOptions = catalog();
    if (kind === 'mode') configOptions[2].currentValue = configOptions[2].options[0].value = 'auto';
    if (kind === 'model') configOptions.splice(0, 1);
    const result = { sessionId: kind === 'identity' ? 'foreign' : kind === 'id-missing' ? undefined : 'native',
      configOptions: kind === 'config' ? [] : configOptions, _meta: { private: 'private account details' } };
    queueMicrotask(() => {
      let output = '';
      if (kind === 'foreign') output += update('foreign', 'usage_update');
      if (kind === 'new-owner-mismatch') output += update('foreign', 'usage_update');
      if (kind === 'history') output += update('native', 'agent_message_chunk');
      if (kind === 'unknown') output += update('native', 'unverified');
      if (kind === 'flood') for (let index = 0; index < 1001; index++) output += update('native', 'usage_update');
      if (kind === 'reverse') output += JSON.stringify({ jsonrpc: '2.0', id: 'callback', method: 'session/request_permission', params: {} }) + '\n';
      output += JSON.stringify({ jsonrpc: '2.0', id: request.id, ...(kind === 'rpc' || kind === 'cleanup'
        ? { error: { code: -32000, message: 'private account details' } } : { result }) }) + '\n';
      if (kind === 'same-burst-foreign') output += update('foreign', 'usage_update');
      if (kind === 'same-burst-history') output += update('native', 'agent_message_chunk');
      if (kind === 'same-burst-metadata') output += update('native', 'usage_update');
      if (kind === 'same-burst-config') output += JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: {
        sessionId: 'native', update: { sessionUpdate: 'config_option_update', configOptions: catalog().map(option => option.id === 'mode'
          ? { ...option, currentValue: 'auto', options: [{ value: 'auto', name: 'Auto' }] } : option) },
      } }) + '\n';
      child.stdout.write(output);
    });
  });
  return { client, requests, cleanup };
}

test.each([undefined, 'native'])('uses exactly new or history-free resume with empty MCP (%s)', async savedSessionId => {
  const value = fixture();
  try {
    const session = await openAntigravitySession(value.client, { version: '1.5.9', cwd: '/synthetic', savedSessionId });
    expect(value.requests).toHaveLength(1);
    expect(value.requests[0]).toMatchObject({ method: savedSessionId ? 'session/resume' : 'session/new',
      params: { cwd: '/synthetic', mcpServers: [], ...(savedSessionId ? { sessionId: savedSessionId } : {}) } });
    expect(session.sessionId).toBe('native'); expect(session.defaults.thought_level).toBe('high'); expect(Object.isFrozen(session.defaults)).toBe(true);
    expect(JSON.stringify(session)).not.toContain('private account details'); expect(value.cleanup).not.toHaveBeenCalled();
  } finally { await value.client.close(); }
});

test.each(['identity', 'id-missing', 'config', 'model', 'mode', 'foreign', 'history', 'unknown', 'flood', 'reverse', 'rpc',
  'same-burst-foreign', 'same-burst-history', 'same-burst-config'])('invalid or historical preparation retires without creating a replacement (%s)', async kind => {
  const value = fixture(kind);
  await expect(openAntigravitySession(value.client, { version: '1.5.9', cwd: '/synthetic', savedSessionId: 'native' }))
    .rejects.toThrow('Antigravity session preparation failed');
  expect(value.requests).toHaveLength(1); expect(value.cleanup).toHaveBeenCalledTimes(1); expect(value.client.isClosed).toBe(true);
});

test('cleanup failure is not hidden by original preparation error', async () => {
  const value = fixture('cleanup');
  await expect(openAntigravitySession(value.client, { version: '1.5.9', cwd: '/synthetic', savedSessionId: 'native' }))
    .rejects.toThrow('Antigravity session preparation cleanup failed');
});

test('new session metadata binds first observed owner and rejects a different result identity', async () => {
  const value = fixture('new-owner-mismatch');
  await expect(openAntigravitySession(value.client, { version: '1.5.9', cwd: '/synthetic' })).rejects.toThrow('preparation failed');
  expect(value.requests).toHaveLength(1); expect(value.cleanup).toHaveBeenCalledTimes(1);
});

test('new result binds ownership before legal same-burst metadata without depending on chunk boundaries', async () => {
  const value = fixture('same-burst-metadata');
  try {
    await expect(openAntigravitySession(value.client, { version: '1.5.9', cwd: '/synthetic' })).resolves.toMatchObject({ sessionId: 'native' });
    expect(value.client.isClosed).toBe(false);
  } finally { await value.client.close(); }
});

test.each([{ version: 'invalid-version', cwd: '/synthetic' }, { version: '', cwd: '/synthetic' }, { version: '1.5.9', cwd: 'relative' },
  ...['', 'x'.repeat(501), 'id\n'].map(savedSessionId => ({ version: '1.5.9', cwd: '/synthetic', savedSessionId }))])('invalid request preflight sends nothing (%j)', async options => {
  const value = fixture();
  try { await expect(openAntigravitySession(value.client, options)).rejects.toThrow('options are unavailable'); expect(value.requests).toEqual([]); }
  finally { await value.client.close(); }
});

test('normalizes initial auto mode to default via session/set_config_option on 1.5.10+ builds', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {});
  const requests: Array<{ id?: number | string; method: string; params: Record<string, unknown> }> = [];
  child.stdin.on('data', (chunk: Buffer) => {
    const req = JSON.parse(chunk.toString());
    requests.push(req);
    queueMicrotask(() => {
      if (req.method === 'session/new') {
        const autoCatalog = catalog().map(option => option.id === 'mode'
          ? { id: 'mode', type: 'select', currentValue: 'auto', options: [{ value: 'default', name: 'Default' }, { value: 'auto', name: 'Auto' }] }
          : option);
        child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { sessionId: 'native', configOptions: autoCatalog } }) + '\n');
      } else if (req.method === 'session/set_config_option') {
        const defaultCatalog = catalog().map(option => option.id === 'mode'
          ? { id: 'mode', type: 'select', currentValue: 'default', options: [{ value: 'default', name: 'Default' }, { value: 'auto', name: 'Auto' }] }
          : option);
        child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native', update: { sessionUpdate: 'current_mode_update', currentModeId: 'default' } } }) + '\n');
        child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { configOptions: defaultCatalog } }) + '\n');
      }
    });
  });
  try {
    const session = await openAntigravitySession(client, { version: '1.5.28', cwd: '/synthetic' });
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ method: 'session/set_config_option', params: { sessionId: 'native', configId: 'mode', value: 'default' } });
    expect(session.configOptions.find(o => o.id === 'mode')?.currentValue).toBe('default');
    expect(session.defaults.mode).toBe('default');
  } finally {
    await client.close();
  }
});

test('even exact missing-like error does not authorize automatic new or prompt', async () => {
  const request = jest.fn(async () => { throw new AntigravityRpcError('Session not found', -32000); });
  const close = jest.fn(async () => {});
  const client = { request, close, subscribe: () => () => {} } as unknown as AntigravityAcpClient;
  await expect(openAntigravitySession(client, { version: '1.5.9', cwd: '/synthetic', savedSessionId: 'native' })).rejects.toThrow('preparation failed');
  expect(request).toHaveBeenCalledTimes(1); expect(close).toHaveBeenCalledTimes(1);
});

test.each([undefined, 'native'])('forwards fresh explicit MCP config with eager loading metadata on new and resume (%s)', async savedSessionId => {
  const value = fixture();
  const mcpServers = [{ name: 'cockpit-memory', command: 'node', args: ['/scratch/stub.cjs'], env: [{ name: 'TOKEN', value: 'synthetic' }] }];
  try {
    await openAntigravitySession(value.client, { version: '1.5.28', cwd: '/synthetic', savedSessionId, mcpServers });
    expect(value.requests[0].params).toMatchObject({
      mcpServers: [{ ...mcpServers[0], command: process.execPath }],
      _meta: { antigravity: { eagerMcpServers: ['cockpit-memory'], forceAllToolsEager: true } },
    });
  } finally { await value.client.close(); }
});

test('invalid MCP preflight sends no RPC and does not expose tokens', async () => {
  const value = fixture();
  try {
    await expect(openAntigravitySession(value.client, { version: '1.5.9', cwd: '/synthetic',
      mcpServers: [{ name: 'invalid', command: 'node', args: [], env: [{ name: 'INVALID=NAME', value: 'private' }] }] }))
      .rejects.toThrow('Antigravity MCP environment is invalid');
    expect(value.requests).toEqual([]);
  } finally { await value.client.close(); }
});

test.each([undefined, 'native'])('uses the exact Antigravity append extension on new and resume (%s)', async savedSessionId => {
  const value = fixture();
  try {
    await openAntigravitySession(value.client, { version: '1.5.9', cwd: '/synthetic', savedSessionId, instructionAppend: 'synthetic instructions' });
    expect(value.requests[0].params).toMatchObject({ _meta: { antigravity: { systemPrompt: { append: 'synthetic instructions' } } } });
    expect(value.requests[0].params).not.toHaveProperty('systemPrompt');
  } finally { await value.client.close(); }
});

test.each(['bad\0', 'x'.repeat(65537)])('invalid append sends nothing (%#)', async instructionAppend => {
  const value = fixture();
  try {
    await expect(openAntigravitySession(value.client, { version: '1.5.9', cwd: '/synthetic', instructionAppend })).rejects.toThrow('instructions are invalid');
    expect(value.requests).toEqual([]);
  } finally { await value.client.close(); }
});

test.each(['agent_message_chunk', 'user_message_chunk', 'agent_thought_chunk', 'tool_call', 'config_option_update'])('preparation guard rejects pre-prompt history/drift (%s)', async sessionUpdate => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const cleanup = jest.fn(async () => {}), client = new AntigravityAcpClient(child as unknown as ChildProcess, cleanup);
  const config = catalog().map(option => ({ ...option, currentValue: option.id === 'model' ? 'changed-model' : option.currentValue,
    options: option.id === 'model' ? [{ value: 'changed-model', name: 'Changed model' }] : option.options }));
  const remove = guardAntigravitySessionPreparation(client, 'native', () => catalog());
  child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native', update: { sessionUpdate, configOptions: config } } }) + '\n');
  expect(client.isClosed).toBe(true); await client.close(); remove(); expect(cleanup).toHaveBeenCalledTimes(1);
});

test('preparation accepts validated expected metadata while owner remains available for atomic transfer', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {});
  const remove = guardAntigravitySessionPreparation(client, 'native', () => catalog());
  child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native',
    update: { sessionUpdate: 'config_option_update', configOptions: catalog() } } }) + '\n');
  expect(client.isClosed).toBe(false); remove(); await client.close();
});

test.each(['safe', 'drift', 'history'])('resume/config/atomic prompt handoff preserves final selection (%s)', async kind => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {});
  const methods: string[] = [];
  const config = catalog(); config[1].options.push({ value: 'low', name: 'Low' });
  const frame = (update: object) => JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native', update } }) + '\n';
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()); methods.push(request.method);
    queueMicrotask(() => {
      if (request.method === 'session/resume') child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id,
        result: { sessionId: 'native', configOptions: config } }) + '\n');
      if (request.method === 'session/set_config_option') {
        const selected = config.map(option => ({ ...option, currentValue: option.id === 'thought_level' ? 'low' : option.currentValue }));
        child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { configOptions: selected } }) + '\n'
          + (kind === 'history' ? frame({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'old history' } })
            : frame({ sessionUpdate: 'config_option_update', configOptions: kind === 'drift' ? config : selected })));
      }
      if (request.method === 'session/prompt') child.stdout.write(frame({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'CODE' } })
        + JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { stopReason: 'end_turn', usage: {
          inputTokens: 1, outputTokens: 1, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 2,
        } } }) + '\n');
    });
  });
  const remove = guardAntigravitySessionPreparation(client, 'native');
  try {
    const session = await openAntigravitySession(client, { version: '1.5.9', cwd: '/synthetic', savedSessionId: 'native' });
    const work = async () => {
      await configureAntigravitySession(client, session, { effort: 'low' });
      remove();
      return probeAntigravityContinuityTurn(client, 'native', 'recall', 'CODE', session.configOptions);
    };
    if (kind === 'safe') { await expect(work()).resolves.toMatchObject({ exactRecallVerified: true }); expect(methods).toEqual(['session/resume', 'session/set_config_option', 'session/prompt']); }
    else { await expect(work()).rejects.toThrow(); expect(methods).toEqual(['session/resume', 'session/set_config_option']); }
  } finally { remove(); await client.close(); }
});
