import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';
import { AntigravityAcpClient, AntigravityRpcError, antigravityRecord, type AntigravityReply, type AntigravityRpcMessage } from '../src/services/backends/antigravityProtocol';

function fixture(maxBytes?: number, drain: () => Promise<void> = async () => {}) {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const cleanup = jest.fn(drain);
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, cleanup, maxBytes);
  const writes: AntigravityRpcMessage[] = [];
  child.stdin.on('data', (chunk: Buffer) => writes.push(JSON.parse(chunk.toString())));
  const send = (frame: object) => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...frame }) + '\n');
  return { child, client, cleanup, writes, send };
}

test('split UTF-8, blank lines, CRLF and multiple large frames decode correctly', async () => {
  const transport = fixture();
  const seen: AntigravityRpcMessage[] = [];
  transport.client.subscribe(frame => { seen.push(frame); return true; });
  const text = '\u2603\ufe0f'.repeat(50_000);
  const bytes = Buffer.from('\n \r\n' + JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { text } }) + '\r\n'
    + JSON.stringify({ jsonrpc: '2.0', method: 'other' }) + '\n');
  for (let offset = 0; offset < bytes.length; offset += 137) transport.child.stdout.write(bytes.subarray(offset, offset + 137));
  expect(seen).toHaveLength(2);
  expect(seen[0].params?.text).toBe(text);
  expect(transport.client.isClosed).toBe(false);
  expect(transport.writes).toEqual([]);
  expect(transport.client.diagnostics).toEqual({ stdoutBytes: bytes.length, stderrBytes: 0 });
  await transport.client.close();
});

test('initialization stays an explicit numeric-ID request with no auth or session side effects', async () => {
  const transport = fixture();
  expect(transport.writes).toEqual([]);
  expect('respond' in transport.client).toBe(false);
  expect('reject' in transport.client).toBe(false);
  const initialize = transport.client.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
  expect(transport.writes).toEqual([{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } }]);
  transport.send({ id: 1, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
  await expect(initialize).resolves.toMatchObject({ protocolVersion: 1 });
  expect(transport.writes).toHaveLength(1);
  await transport.client.close();
});

test('synchronous response hook runs before following notifications in the same stdout burst', async () => {
  const transport = fixture(); const ordering: string[] = [];
  transport.client.subscribe(() => { ordering.push('notification'); });
  const requested = transport.client.request('session/prompt', {}, 45_000, () => { ordering.push('response'); });
  transport.child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { stopReason: 'end_turn' } }) + '\n'
    + JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: {} }) + '\n');
  await requested; expect(ordering).toEqual(['response', 'notification']); await transport.client.close();
});

test('failed synchronous response hook rejects request and retires native transport without payload leakage', async () => {
  const transport = fixture(); const requested = transport.client.request('session/prompt', {}, 45_000, () => { throw new Error('private'); });
  const rejected = expect(requested).rejects.toThrow('Antigravity ACP result handler failed');
  transport.send({ id: 1, result: {} }); await rejected; await transport.client.close();
});

test('intentional EOF keeps subscribers and malformed-frame validation until native exit', async () => {
  const transport = fixture(); const seen = jest.fn(); transport.client.subscribe(seen);
  transport.client.endInput(); transport.client.endInput();
  await new Promise(resolve => setImmediate(resolve));
  expect(transport.client.isClosed).toBe(false); expect(transport.cleanup).not.toHaveBeenCalled();
  transport.send({ method: 'session/update', params: { content: 'late' } });
  expect(seen).toHaveBeenCalledTimes(1);
  transport.child.stdout.write('invalid private frame\n');
  expect((await transport.client.closed).message).toBe('Malformed Antigravity ACP frame');
  await transport.client.close(); expect(transport.cleanup).toHaveBeenCalledTimes(1);
});

test('EOF late listener failure remains terminal rather than a successful input-end close', async () => {
  const transport = fixture(); transport.client.subscribe(() => { throw new Error('private tool activity'); });
  transport.client.endInput(); await new Promise(resolve => setImmediate(resolve));
  transport.send({ method: 'session/update', params: { update: { sessionUpdate: 'tool_call' } } });
  expect((await transport.client.closed).message).toBe('Antigravity ACP listener failed');
  await transport.client.close();
});

test('intentional EOF native exit closes normally, but input-end exceptions fail closed', async () => {
  const transport = fixture(); transport.client.endInput(); transport.child.emit('exit', 0);
  expect(transport.client.isClosed).toBe(false); transport.child.stdout.end();
  expect((await transport.client.closed).message).toBe('Antigravity ACP stdout ended'); await transport.client.close();
  const failure = fixture(); jest.spyOn(failure.child.stdin, 'end').mockImplementation(() => { throw new Error('private'); });
  failure.client.endInput(); expect((await failure.client.closed).message).toBe('Antigravity ACP input close failed'); await failure.client.close();
});

test('intentional EOF validates partial or late data after root exit before accepting output drain', async () => {
  const partial = fixture(); partial.client.endInput(); partial.child.stdout.write('{"jsonrpc":"2.0"');
  partial.child.emit('exit', 0); partial.child.stdout.end();
  expect((await partial.client.closed).message).toBe('Truncated Antigravity ACP frame'); await partial.client.close();
  const late = fixture(); late.client.subscribe(() => { throw new Error('late'); }); late.client.endInput(); late.child.emit('exit', 0);
  late.send({ method: 'session/update', params: { update: { sessionUpdate: 'tool_call' } } });
  expect((await late.client.closed).message).toBe('Antigravity ACP listener failed'); await late.client.close();
});

test('intentional EOF root exit with inherited output pipe cannot wait indefinitely', async () => {
  jest.useFakeTimers();
  try {
    const transport = fixture(); transport.client.endInput(); transport.child.emit('exit', 0);
    await jest.advanceTimersByTimeAsync(2_000);
    expect((await transport.client.closed).message).toBe('Antigravity ACP output drain timed out'); await transport.client.close();
  } finally { jest.useRealTimers(); }
});

test('outbound IDs, reverse numeric/string/zero IDs and unsolicited replies have independent namespaces', async () => {
  const transport = fixture();
  const first = transport.client.request('first');
  const second = transport.client.request('second');
  const seen: Array<string | number | undefined> = [];
  const replies = new Map<string | number, AntigravityReply>();
  transport.client.subscribe((frame, reply) => { seen.push(frame.id); replies.set(reply!.id, reply!); return true; });
  for (const id of [0, 1, '1', 'native-question']) transport.send({ id, method: 'question' });
  transport.send({ id: '1', result: 'wrong namespace' });
  transport.send({ id: 999, result: 'unsolicited' });
  transport.send({ id: 2, result: 'second reply' });
  transport.send({ id: 1, result: 'first reply' });
  transport.send({ id: 1, result: 'duplicate reply' });
  await expect(first).resolves.toBe('first reply');
  await expect(second).resolves.toBe('second reply');
  expect(seen).toEqual([0, 1, '1', 'native-question']);
  expect(replies.get(0)!.respond({ outcome: 'cancelled' })).toBe(true);
  expect(replies.get(1)!.reject()).toBe(true);
  expect(replies.get('1')!.respond('string reply')).toBe(true);
  expect(replies.get('native-question')!.respond('answer')).toBe(true);
  for (const id of [0, 1, '1', 'native-question']) {
    expect(replies.get(id)!.respond({})).toBe(false);
    expect(replies.get(id)!.reject()).toBe(false);
  }
  expect(transport.writes.slice(2).map(frame => frame.id)).toEqual([0, 1, '1', 'native-question']);
  await transport.client.close();
});

test('only the explicit listener claim sends its synchronous answer and excludes other listeners', async () => {
  const transport = fixture();
  let owner!: AntigravityReply;
  transport.client.subscribe((_frame, reply) => {
    expect(reply!.respond({ outcome: 'approved' })).toBe(true);
    expect(transport.writes).toEqual([]);
    // No claim: a notification-style listener cannot auto-approve a tool.
  });
  transport.client.subscribe((_frame, reply) => {
    owner = reply!;
    expect(owner.respond({ outcome: 'cancelled' })).toBe(true);
    expect(owner.respond({ outcome: 'approved' })).toBe(false);
    return true;
  });
  const later = jest.fn();
  transport.client.subscribe(later);
  transport.send({ id: 0, method: 'session/request_permission' });
  expect(transport.writes).toEqual([{ jsonrpc: '2.0', id: 0, result: { outcome: 'cancelled' } }]);
  expect(later).not.toHaveBeenCalled();
  expect(owner.respond({})).toBe(false);
  await transport.client.close();
});

test.each(['session/request_permission', 'terminal/create', 'fs/read_text_file', 'unknown/callback'])('unclaimed %s is rejected, never auto-approved', async method => {
  const transport = fixture();
  const unsubscribe = transport.client.subscribe((_frame, reply) => { reply!.respond({ outcome: 'approved' }); });
  transport.send({ id: 0, method });
  expect(transport.writes[0]).toEqual({ jsonrpc: '2.0', id: 0, error: { code: -32601, message: 'No active Antigravity interaction' } });
  unsubscribe();
  transport.send({ id: 'next', method });
  expect(transport.writes[1]).toMatchObject({ id: 'next', error: { code: -32601 } });
  expect(transport.writes.every(frame => !Object.hasOwn(frame, 'result'))).toBe(true);
  await transport.client.close();
});

test('claiming without answering does not invent a permission decision', async () => {
  const transport = fixture();
  let owner!: AntigravityReply;
  transport.client.subscribe((_frame, reply) => { owner = reply!; return true; });
  transport.send({ id: 'permission', method: 'session/request_permission' });
  expect(transport.writes).toEqual([]);
  await transport.client.close();
  expect(owner.respond({ outcome: 'approved' })).toBe(false);
  expect(owner.reject()).toBe(false);
  expect(transport.writes).toEqual([]);
});

test.each([false, undefined])('a delayed nonclaiming observer cannot respond or reject another subscriber\'s claim (claim=%p)', async claim => {
  const transport = fixture();
  let observer!: AntigravityReply;
  let owner!: AntigravityReply;
  let delayed!: Promise<boolean[]>;
  transport.client.subscribe((_frame, reply) => {
    observer = reply!;
    delayed = Promise.resolve().then(() => [observer.respond({ outcome: 'approved' }), observer.reject()]);
    return claim;
  });
  transport.client.subscribe((_frame, reply) => { owner = reply!; return true; });
  transport.send({ id: 0, method: 'session/request_permission' });
  await expect(delayed).resolves.toEqual([false, false]);
  expect(transport.writes).toEqual([]);
  expect(owner.respond({ outcome: 'cancelled' })).toBe(true);
  expect(transport.writes).toEqual([{ jsonrpc: '2.0', id: 0, result: { outcome: 'cancelled' } }]);
  await transport.client.close();
});

test('unsubscribe rejects every claimed pending request exactly once and invalidates its handles', async () => {
  const transport = fixture();
  const owners: AntigravityReply[] = [];
  const unsubscribe = transport.client.subscribe((_frame, reply) => { owners.push(reply!); return true; });
  transport.send({ id: 0, method: 'session/request_permission' });
  transport.send({ id: 'other', method: 'question' });
  expect(transport.writes).toEqual([]);
  unsubscribe();
  unsubscribe();
  expect(transport.writes).toEqual([0, 'other'].map(id => ({
    jsonrpc: '2.0', id, error: { code: -32601, message: 'No active Antigravity interaction' },
  })));
  for (const owner of owners) {
    expect(owner.respond({ outcome: 'approved' })).toBe(false);
    expect(owner.reject()).toBe(false);
  }
  expect(transport.writes).toHaveLength(2);
  await transport.client.close();
});

test.each(['answered', 'unsubscribed'])('a stale handle cannot settle a newer permission with the same native ID (%s)', async settlement => {
  const transport = fixture();
  const owners: AntigravityReply[] = [];
  const listener = (_frame: AntigravityRpcMessage, reply?: AntigravityReply) => { owners.push(reply!); return true; };
  const unsubscribe = transport.client.subscribe(listener);
  transport.send({ id: 'reused', method: 'session/request_permission' });
  if (settlement === 'answered') expect(owners[0].respond({ outcome: 'cancelled' })).toBe(true);
  else { unsubscribe(); transport.client.subscribe(listener); }
  transport.send({ id: 'reused', method: 'session/request_permission' });
  expect(owners).toHaveLength(2);
  expect(owners[0]).not.toBe(owners[1]);
  expect(owners[0].respond({ outcome: 'approved' })).toBe(false);
  expect(owners[0].reject()).toBe(false);
  expect(transport.writes).toHaveLength(1);
  expect(owners[1].respond({ outcome: 'cancelled' })).toBe(true);
  expect(transport.writes[1]).toEqual({ jsonrpc: '2.0', id: 'reused', result: { outcome: 'cancelled' } });
  await transport.client.close();
});

test('duplicate callback registrations have distinct handles and unsubscribe ownership', async () => {
  const transport = fixture();
  const replies: AntigravityReply[] = [];
  const listener = (_frame: AntigravityRpcMessage, reply?: AntigravityReply) => {
    replies.push(reply!);
    return replies.length > 1;
  };
  const unsubscribeObserver = transport.client.subscribe(listener);
  const unsubscribeOwner = transport.client.subscribe(listener);
  transport.send({ id: 1, method: 'question' });
  expect(replies).toHaveLength(2);
  expect(replies[0]).not.toBe(replies[1]);
  expect(replies[0].respond('wrong owner')).toBe(false);
  unsubscribeObserver();
  expect(transport.writes).toEqual([]);
  expect(replies[1].respond('owned')).toBe(true);
  transport.send({ id: 2, method: 'question' });
  expect(replies).toHaveLength(3);
  unsubscribeOwner();
  expect(replies[2].respond('unsubscribed')).toBe(false);
  expect(transport.writes).toEqual([
    { jsonrpc: '2.0', id: 1, result: 'owned' },
    { jsonrpc: '2.0', id: 2, error: { code: -32601, message: 'No active Antigravity interaction' } },
  ]);
  await transport.client.close();
});

test('notifications provide no reply handle and duplicate subscriptions remain independently removable', async () => {
  const transport = fixture();
  const listener = jest.fn(() => true);
  const unsubscribe = transport.client.subscribe(listener);
  transport.client.subscribe(listener);
  transport.send({ method: 'update' });
  expect(listener).toHaveBeenCalledTimes(2);
  expect(listener).toHaveBeenLastCalledWith({ jsonrpc: '2.0', method: 'update' }, undefined);
  unsubscribe();
  transport.send({ method: 'update' });
  expect(listener).toHaveBeenCalledTimes(3);
  expect(transport.writes).toEqual([]);
  await transport.client.close();
});

test('unsubscribing during a callback invalidates its staged response before any claim', async () => {
  const transport = fixture();
  let cancelled!: AntigravityReply;
  const unsubscribe = transport.client.subscribe((_frame, reply) => {
    cancelled = reply!;
    expect(cancelled.respond({ outcome: 'approved' })).toBe(true);
    unsubscribe();
    expect(cancelled.reject()).toBe(false);
    return true;
  });
  transport.client.subscribe((_frame, reply) => {
    expect(reply!.respond({ outcome: 'cancelled' })).toBe(true);
    return true;
  });
  transport.send({ id: 'question', method: 'session/request_permission' });
  expect(cancelled.respond({ outcome: 'approved' })).toBe(false);
  expect(transport.writes).toEqual([{ jsonrpc: '2.0', id: 'question', result: { outcome: 'cancelled' } }]);
  await transport.client.close();
});

test.each([
  'private-non-json', '[]', 'null', '0', '{}', '[{"jsonrpc":"2.0","method":"x"}]',
  '{"jsonrpc":"1.0","method":"x"}', '{"method":"x"}',
  '{"jsonrpc":"2.0","id":null,"result":0}', '{"jsonrpc":"2.0","id":true,"result":0}',
  '{"jsonrpc":"2.0","id":1.5,"result":0}', '{"jsonrpc":"2.0","id":9007199254740992,"result":0}',
  '{"jsonrpc":"2.0","id":1,"result":0,"error":{}}', '{"jsonrpc":"2.0","id":1}',
  '{"jsonrpc":"2.0","method":""}', '{"jsonrpc":"2.0","method":42}',
  '{"jsonrpc":"2.0","method":"x","result":null}', '{"jsonrpc":"2.0","method":"x","error":null}',
  '{"jsonrpc":"2.0","method":"x","params":[]}', '{"jsonrpc":"2.0","method":"x","params":null}',
  '{"jsonrpc":"2.0","method":"x","params":"private"}',
  '{"jsonrpc":"2.0","id":1,"result":0,"params":{}}',
  '{"jsonrpc":"2.0","error":{"code":1,"message":"private"}}',
  '{"jsonrpc":"2.0","id":1,"error":null}', '{"jsonrpc":"2.0","id":1,"error":[]}',
  '{"jsonrpc":"2.0","id":1,"error":{"code":"bad","message":"private"}}',
  '{"jsonrpc":"2.0","id":1,"error":{"code":1.5,"message":"private"}}',
  '{"jsonrpc":"2.0","id":1,"error":{"code":1}}',
])('invalid envelope fails closed without echoing input (%#)', async line => {
  const transport = fixture();
  const pending = transport.client.request('session/prompt');
  transport.child.stdout.write(line + '\n');
  await expect(pending).rejects.toThrow('Malformed Antigravity ACP frame');
  expect((await transport.client.closed).message).not.toContain('private');
  await transport.client.close();
  expect(transport.cleanup).toHaveBeenCalledTimes(1);
});

test.each([Buffer.from([0xc3, 0x28, 0x0a]), Buffer.from([0xc3, 0x0a])])('invalid or incomplete UTF-8 before a newline fails closed', async bytes => {
  const transport = fixture();
  transport.child.stdout.write(bytes);
  expect((await transport.client.closed).message).toBe('Malformed Antigravity ACP frame');
  await transport.client.close();
});

test.each([true, false])('oversized inbound frame fails closed (terminated=%p)', async terminated => {
  const transport = fixture(128);
  transport.child.stdout.write('x'.repeat(129) + (terminated ? '\n' : ''));
  expect((await transport.client.closed).message).toBe('Antigravity ACP frame too large');
  await transport.client.close();
});

test('raw incomplete UTF-8 bytes count towards the frame limit', async () => {
  const transport = fixture(4);
  transport.child.stdout.write(Buffer.from([0x61, 0x61, 0x61, 0xe2]));
  expect(transport.client.isClosed).toBe(false);
  transport.child.stdout.write(Buffer.from([0x98]));
  expect((await transport.client.closed).message).toBe('Antigravity ACP frame too large');
  await transport.client.close();
});

test('frame limits apply independently to each line and allow the exact byte boundary', async () => {
  const text = '\u2603';
  const line = JSON.stringify({ jsonrpc: '2.0', method: 'update', params: { text } });
  const transport = fixture(Buffer.byteLength(line));
  const seen = jest.fn();
  transport.client.subscribe(seen);
  transport.child.stdout.write((line + '\n').repeat(3));
  expect(seen).toHaveBeenCalledTimes(3);
  expect(transport.client.isClosed).toBe(false);
  await transport.client.close();
});

test('the default and an increased configured frame limit remain bounded at 32 MiB', async () => {
  const bytes = Buffer.alloc(32 * 1024 * 1024 + 1, 0x78);
  for (const limit of [undefined, 64 * 1024 * 1024, NaN, Infinity, 0, -1]) {
    const transport = fixture(limit);
    transport.child.stdout.write(bytes);
    expect((await transport.client.closed).message).toBe('Antigravity ACP frame too large');
    await transport.client.close();
  }
});

test('oversized outbound frames fail without writing or retrying', async () => {
  const transport = fixture(128);
  await expect(transport.client.request('session/prompt', { text: 'x'.repeat(129) })).rejects.toThrow('Antigravity ACP frame too large');
  expect(transport.writes).toEqual([]);
  await transport.client.close();
});

test('RPC errors preserve code/data for classification without closing or automatically retrying', async () => {
  const transport = fixture();
  const result = transport.client.request('session/new');
  transport.send({ id: 1, error: { code: -32000, message: 'Authentication required', data: { reason: 'missing' } } });
  await expect(result).rejects.toEqual(new AntigravityRpcError('Authentication required', -32000, { reason: 'missing' }));
  expect(transport.client.isClosed).toBe(false);
  expect(transport.writes).toHaveLength(1);
  const next = transport.client.request('explicit/next');
  transport.send({ id: 2, result: null });
  await expect(next).resolves.toBeNull();
  await transport.client.close();
});

test('zero disables the request deadline until explicit reply', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  const transport = fixture();
  try {
    const pending = transport.client.request('session/prompt', {}, 0);
    jest.advanceTimersByTime(24 * 60 * 60_000);
    expect(transport.client.isClosed).toBe(false);
    transport.send({ id: 1, result: 'complete' });
    await expect(pending).resolves.toBe('complete');
  } finally {
    await transport.client.close();
    jest.useRealTimers();
  }
});

test('timeout closes all pending work, invalidates reverse claims and never retries late replies', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  const transport = fixture();
  try {
    const slow = transport.client.request('slow', {}, 5);
    const other = transport.client.request('other');
    const results = Promise.allSettled([slow, other]);
    let owner!: AntigravityReply;
    transport.client.subscribe((_frame, reply) => { owner = reply!; return true; });
    transport.send({ id: 'unanswered', method: 'question' });
    jest.advanceTimersByTime(5);
    expect((await results).map(result => result.status)).toEqual(['rejected', 'rejected']);
    await expect(transport.client.request('next')).rejects.toThrow('timed out');
    transport.send({ id: 1, result: 'late' });
    transport.client.notify('after/close');
    expect(owner.respond({})).toBe(false);
    expect(owner.reject()).toBe(false);
    expect(transport.writes.map(frame => frame.method)).toEqual(['slow', 'other']);
    await transport.client.close();
    expect(transport.cleanup).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    await transport.client.close();
    jest.useRealTimers();
  }
});

test.each(['exit', 'process-close', 'spawn-error', 'stdin-error', 'stdout-error', 'stderr-error', 'input-end', 'input-close', 'stdout-close', 'eof', 'truncated', 'truncated-utf8'])('%s fails pending RPCs and reverse interactions', async failure => {
  const transport = fixture();
  const pending = transport.client.request('session/prompt');
  let owner!: AntigravityReply;
  transport.client.subscribe((_frame, reply) => { owner = reply!; return true; });
  transport.send({ id: 'unanswered', method: 'question' });
  if (failure === 'exit') transport.child.emit('exit', 1);
  else if (failure === 'process-close') transport.child.emit('close', 1);
  else if (failure === 'spawn-error') transport.child.emit('error', new Error('private-path'));
  else if (failure === 'input-end') transport.child.stdin.end();
  else if (failure === 'input-close') transport.child.stdin.emit('close');
  else if (failure === 'stdout-close') transport.child.stdout.emit('close');
  else if (failure === 'eof' || failure.startsWith('truncated')) {
    if (failure === 'truncated') transport.child.stdout.write('{"private":');
    if (failure === 'truncated-utf8') transport.child.stdout.write(Buffer.from([0xe2]));
    transport.child.stdout.end();
  } else transport.child[failure.split('-')[0] as 'stdin' | 'stdout' | 'stderr'].emit('error', new Error('private'));
  await expect(pending).rejects.toThrow(/Antigravity ACP/);
  const error = await transport.client.closed;
  expect(error.message).not.toContain('private');
  if (failure.startsWith('truncated')) expect(error.message).toBe('Truncated Antigravity ACP frame');
  expect(owner.respond({})).toBe(false);
  expect(owner.reject()).toBe(false);
  await transport.client.close();
  expect(transport.cleanup).toHaveBeenCalledTimes(1);
});

test('an EOF tail is truncated even if it is parseable JSON or only whitespace', async () => {
  for (const tail of [JSON.stringify({ jsonrpc: '2.0', method: 'update' }), ' ']) {
    const transport = fixture();
    const listener = jest.fn();
    transport.client.subscribe(listener);
    transport.child.stdout.end(tail);
    expect((await transport.client.closed).message).toBe('Truncated Antigravity ACP frame');
    expect(listener).not.toHaveBeenCalled();
    await transport.client.close();
  }
});

test.each(['throw', 'callback', 'unwritable'])('a %s write failure retires pending work', async failure => {
  const transport = fixture();
  if (failure === 'throw') jest.spyOn(transport.child.stdin, 'write').mockImplementation(() => { throw new Error('private'); });
  else if (failure === 'callback') jest.spyOn(transport.child.stdin, 'write').mockImplementation((_chunk, callback) => {
    (callback as unknown as (error: Error) => void)(new Error('private'));
    return false;
  });
  else Object.defineProperty(transport.child.stdin, 'writable', { value: false });
  await expect(transport.client.request('session/prompt')).rejects.toThrow('Antigravity ACP write failed');
  expect(transport.writes).toEqual([]);
  await transport.client.close();
});

test('serialization failure is fatal without exposing arbitrary params', async () => {
  const transport = fixture();
  const circular: Record<string, unknown> = { private: 'secret' };
  circular.self = circular;
  await expect(transport.client.request('session/prompt', circular)).rejects.toThrow('Antigravity ACP write failed');
  expect(transport.writes).toEqual([]);
  await transport.client.close();
});

test('missing mandatory pipes fail closed without launching or replacing a child', async () => {
  const child = new EventEmitter();
  const cleanup = jest.fn(async () => {});
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, cleanup);
  await expect(client.closed).resolves.toEqual(new Error('Antigravity ACP pipes unavailable'));
  await expect(client.request('initialize')).rejects.toThrow('Antigravity ACP pipes unavailable');
  await client.close();
  expect(cleanup).toHaveBeenCalledTimes(1);
});

test('duplicate outstanding reverse IDs and listener failures close without sensitive text', async () => {
  const duplicate = fixture();
  duplicate.client.subscribe(() => true);
  duplicate.send({ id: 0, method: 'question' });
  duplicate.send({ id: 0, method: 'question' });
  expect((await duplicate.client.closed).message).toBe('Duplicate Antigravity ACP request ID');
  await duplicate.client.close();
  const throwing = fixture();
  let owner!: AntigravityReply;
  throwing.client.subscribe((_frame, reply) => {
    owner = reply!;
    owner.respond({ outcome: 'approved' });
    throw new Error('private');
  });
  throwing.send({ id: 'question', method: 'question' });
  expect((await throwing.client.closed).message).toBe('Antigravity ACP listener failed');
  expect(throwing.writes).toEqual([]);
  expect(owner.respond({ outcome: 'approved' })).toBe(false);
  expect(owner.reject()).toBe(false);
  await throwing.client.close();
});

test('close is one shared awaitable promise that drains before resolving', async () => {
  let finishDrain!: () => void;
  const drain = new Promise<void>(resolve => { finishDrain = resolve; });
  const transport = fixture(undefined, () => drain);
  const pending = transport.client.request('session/prompt');
  const stopped = new Error('explicit stop');
  const first = transport.client.close(stopped);
  const second = transport.client.close(new Error('later failure'));
  expect(first).toBe(second);
  await expect(transport.client.closed).resolves.toBe(stopped);
  await expect(pending).rejects.toBe(stopped);
  let drained = false;
  void first.then(() => { drained = true; });
  await Promise.resolve();
  expect(drained).toBe(false);
  expect(transport.cleanup).toHaveBeenCalledTimes(1);
  transport.child.emit('exit', 1);
  transport.child.stdout.emit('close');
  expect(transport.client.close()).toBe(first);
  finishDrain();
  await first;
  expect(drained).toBe(true);
  expect(transport.cleanup).toHaveBeenCalledTimes(1);
});

test.each([false, true])('cleanup failure propagates on every close await (event failure=%p)', async eventFailure => {
  const failure = new Error('cleanup could not prove descendant drain');
  const transport = fixture(undefined, async () => { throw failure; });
  if (eventFailure) transport.child.emit('exit', 1);
  const first = transport.client.close();
  await expect(first).rejects.toBe(failure);
  const second = transport.client.close();
  expect(second).toBe(first);
  await expect(second).rejects.toBe(failure);
  expect(transport.cleanup).toHaveBeenCalledTimes(1);
  await expect(transport.client.request('no/replacement')).rejects.toThrow(/Antigravity ACP/);
});

test('diagnostics expose copied byte counts only, never raw stderr/stdout or secret-bearing hints', async () => {
  const transport = fixture();
  const secret = 'open browser https://private.example/oauth?code=secret token=private';
  transport.child.stderr.write(secret.slice(0, 25));
  transport.child.stderr.write(secret.slice(25));
  const frame = JSON.stringify({ jsonrpc: '2.0', method: 'update', params: { text: secret } }) + '\n';
  transport.child.stdout.write(frame);
  const diagnostics = transport.client.diagnostics;
  expect(diagnostics).toEqual({ stdoutBytes: Buffer.byteLength(frame), stderrBytes: Buffer.byteLength(secret) });
  expect(JSON.stringify(diagnostics)).not.toMatch(/secret|private|browser|oauth/);
  diagnostics.stderrBytes = 0;
  expect(transport.client.diagnostics.stderrBytes).toBe(Buffer.byteLength(secret));
  await transport.client.close();
  transport.child.stderr.write('late-secret');
  expect(transport.client.diagnostics.stderrBytes).toBe(Buffer.byteLength(secret));
});

test('record projection is object-only', () => {
  const record = { field: true };
  expect(antigravityRecord(record)).toBe(record);
  for (const value of [undefined, null, [], 'private', 1]) expect(antigravityRecord(value)).toEqual({});
});
