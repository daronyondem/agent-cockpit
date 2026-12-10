import { runAntigravityProcessorTurn } from '../src/services/backends/antigravityProcessorTurn';
import { AntigravityInteractions } from '../src/services/backends/antigravityInteractions';
import type { AntigravityRpcMessage } from '../src/types';
import { chatRuntime, completedTurn, deferred, nextTick, permission, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

const FAILED = 'Antigravity could not complete the processor turn.';
const CANCELLED = 'Antigravity processor cancelled.';
const CLEANUP_FAILED = 'Antigravity processor cleanup failed; new work remains blocked.';
const MCP_NAME = 'mcp_cockpit-memory_memory_search';
const fixtures: ChatRuntimeFixture[] = [];

async function prepared(options: Parameters<typeof chatRuntime>[1] = {}) {
  const value = chatRuntime(undefined, options); fixtures.push(value);
  await value.runtime.prepare({}); return value;
}

function run(value: ChatRuntimeFixture, options: Partial<Parameters<typeof runAntigravityProcessorTurn>[1]> = {}) {
  return runAntigravityProcessorTurn(value.runtime, { text: 'synthetic processor prompt', signal: new AbortController().signal, ...options });
}

function mcpPermission(): AntigravityRpcMessage {
  const message = permission();
  message.params!.toolCall = { sessionUpdate: 'tool_call', toolCallId: 'native-mcp', name: MCP_NAME,
    kind: 'other', status: 'pending', title: `Run ${MCP_NAME}`,
    args: { query: 'synthetic', limit: 1 }, rawInput: { limit: 1, query: 'synthetic' } };
  return message;
}

function observePermission(native: ChatRuntimeFixture, message: AntigravityRpcMessage) {
  const call = structuredClone(message.params!.toolCall as Record<string, unknown>);
  native.update({ ...call, status: 'in_progress' });
  native.update({ ...call, sessionUpdate: 'tool_call_update' });
}

async function expectDrainedFailure(value: ChatRuntimeFixture, gate: ReturnType<typeof deferred<void>>,
  options: Partial<Parameters<typeof runAntigravityProcessorTurn>[1]> = {}) {
  const running = run(value, options), checked = expect(running).rejects.toThrow(FAILED);
  let settled = false; void running.then(() => { settled = true; }, () => { settled = true; });
  try {
    await value.cleanupStarted; await nextTick();
    expect(settled).toBe(false); expect(value.runtime.isClosed).toBe(true);
    expect(value.replies).toEqual([]);
    gate.resolve(); await checked;
    expect(value.stop).toHaveBeenCalledTimes(1);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  } finally { gate.resolve(); await checked; }
}

afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.allSettled(fixtures.splice(0).map(value => value.runtime.close()));
});

describe('private Antigravity processor turn over the actual ACP transport', () => {
  beforeEach(() => {
  });

test('returns only trimmed terminal text, not thoughts, pre-tool prose, tool output or metadata', async () => {
    const value = await prepared({ prompt: (request, native) => {
      native.text('private thought', true); native.text('not the final processor result');
      native.tool(); native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: 'not processor output' } }] });
      native.text('  FINAL'); native.text('_RESULT\n');
      native.write({ jsonrpc: '2.0', id: request.id, result: completedTurn() },
        { jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native-session',
          update: { sessionUpdate: 'config_option_update', configOptions: native.config() } } });
    } });
    await expect(run(value, { text: 'literal /processor-input', model: 'native-model', effort: 'low' })).resolves.toBe('FINAL_RESULT');
    expect(value.requests.map(request => request.method)).toEqual(['session/new', 'session/set_config_option', 'session/prompt']);
    expect(value.requests.at(-1)?.params).toEqual({ sessionId: 'native-session', prompt: [{ type: 'text', text: 'literal /processor-input' }] });
    expect(value.runtime.isClosed).toBe(false);
    value.update({ sessionUpdate: 'usage_update', used: 1, size: 10 });
    expect(value.runtime.isClosed).toBe(false);
    value.text('unsolicited idle text');
    await value.runtime.close(); expect(value.stop).toHaveBeenCalledTimes(1);
  });

  test('successful sequential turns restore the idle guard and native default effort', async () => {
    const value = await prepared();
    await expect(run(value, { effort: 'low' })).resolves.toBe('SYNTHETIC_ANSWER');
    await expect(run(value)).resolves.toBe('SYNTHETIC_ANSWER');
    expect(value.requests.filter(request => request.method === 'session/set_config_option').map(request => request.params?.value)).toEqual(['low', 'high']);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(2);
    expect(value.requests.filter(request => request.method === 'session/new')).toHaveLength(1);
  });

  test.each(['command', 'mcp'])('grants a validated %s once only after the transport subscriber claims its handle', async kind => {
    let insideSubscriber = false, subscriberClaimed = false;
    const value = await prepared({ prompt: (_request, native) => {
      const message = kind === 'command' ? permission() : mcpPermission();
      if (kind === 'command') (message.params!.toolCall as Record<string, unknown>).args = { CommandLine: '/usr/bin/printf SYNTHETIC' };
      observePermission(native, message);
      native.write(message);
      expect(native.replies).toEqual([]);
    } });
    const activate = value.runtime.activate.bind(value.runtime);
    jest.spyOn(value.runtime, 'activate').mockImplementation(observer => activate((message, reply) => {
      insideSubscriber = true;
      try {
        const claimed = observer(message, reply);
        if (reply) subscriberClaimed = claimed === true;
        return claimed;
      } finally { insideSubscriber = false; }
    }));
    const input = AntigravityInteractions.prototype.input;
    const grant = jest.spyOn(AntigravityInteractions.prototype, 'input').mockImplementation(function (this: AntigravityInteractions, text, id, generation) {
      expect(insideSubscriber).toBe(false); expect(subscriberClaimed).toBe(true);
      expect(text).toBe('Allow'); expect(id).toMatch(/^antigravity-decision:/);
      return input.call(this, text, id, generation);
    });
    value.observed.on('reply', (reply: AntigravityRpcMessage) => {
      expect(reply.result).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } });
      const toolCallId = kind === 'command' ? 'native-command' : 'native-mcp';
      value.update({ sessionUpdate: 'tool_call_update', toolCallId, status: 'in_progress' });
      value.update({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed',
        ...(kind === 'command' ? { rawOutput: { exit_code: 0 } } : {}) });
      value.text('PERMISSION_RESULT');
      value.finish(value.requests.find(request => request.method === 'session/prompt')!);
    });
    await expect(run(value, { mcpToolNames: kind === 'mcp' ? [MCP_NAME] : [] })).resolves.toBe('PERMISSION_RESULT');
    expect(grant).toHaveBeenCalledTimes(1); expect(value.replies).toHaveLength(1);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
    expect(value.runtime.isClosed).toBe(false);
  });

  test.each(['question', 'unknown-rpc', 'unadmitted-mcp', 'mcp-args', 'lazy-mcp', 'command-mismatch', 'allow-always', 'plan', 'overlapping'])('unsupported %s retires without fabricated human input or approval', async kind => {
    const value = await prepared({ prompt: (request, native) => {
      let message = kind === 'question' || kind === 'unknown-rpc' ? question() : permission();
      if (kind === 'unknown-rpc') message.method = 'session/unverified_question';
      if (kind === 'unadmitted-mcp' || kind === 'mcp-args' || kind === 'lazy-mcp') message = mcpPermission();
      const call = message.params!.toolCall as Record<string, unknown> | undefined;
      if (kind === 'mcp-args') call!.args = { query: 'different' };
      if (kind === 'lazy-mcp') Object.assign(call!, { name: 'mcp_lazy_ask_permission', title: 'Run mcp_lazy_ask_permission' });
      if (kind === 'command-mismatch') call!.rawInput = { CommandLine: 'private different command' };
      if (kind === 'allow-always') (message.params!.options as Record<string, unknown>[])[0].kind = 'allow_always';
      if (kind === 'plan') call!.kind = 'switch_mode';
      if (call) observePermission(native, message);
      native.write(message);
      if (kind === 'overlapping') native.write({ ...permission(), id: 'second-permission' });
      native.text('must not be returned'); native.finish(request);
    } });
    await expect(run(value, { mcpToolNames: kind === 'unadmitted-mcp' ? [] : [MCP_NAME] })).rejects.toThrow(FAILED);
    expect(value.runtime.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(value.replies)).not.toMatch(/"action":"accept"|"optionId":"allow"/);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test.each(['missing-tool', 'different-id', 'different-name', 'different-kind', 'different-title', 'different-input', 'different-args', 'no-pending'])('permission correlation %s fails before a grant even with end_turn', async kind => {
    const value = await prepared({ prompt: (request, native) => {
      const message = mcpPermission(), call = message.params!.toolCall as Record<string, unknown>;
      if (kind === 'no-pending') native.update({ ...call, status: 'in_progress' });
      else if (kind !== 'missing-tool') observePermission(native, message);
      if (kind === 'different-id') call.toolCallId = 'different-native-tool';
      if (kind === 'different-name') { call.name = 'mcp_cockpit-memory_memory_get'; call.title = 'Run mcp_cockpit-memory_memory_get'; }
      if (kind === 'different-kind') call.kind = 'execute';
      if (kind === 'different-title') call.title = 'Different displayed title';
      if (kind === 'different-input') call.rawInput = call.args = { query: 'different', limit: 1 };
      if (kind === 'different-args') call.args = { query: 'different', limit: 1 };
      native.write(message); native.text('must not be returned'); native.finish(request);
    } });
    const grant = jest.spyOn(AntigravityInteractions.prototype, 'input');
    await expect(run(value, { mcpToolNames: [MCP_NAME, 'mcp_cockpit-memory_memory_get'] })).rejects.toThrow(FAILED);
    expect(grant).not.toHaveBeenCalled(); expect(value.replies).toEqual([]);
    expect(value.stop).toHaveBeenCalledTimes(1);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test('pending tool progress before the queued grant retires without permission success', async () => {
    const value = await prepared({ prompt: (request, native) => {
      const message = permission(); observePermission(native, message); native.write(message);
      native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-command', status: 'in_progress' });
      native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-command', status: 'completed' });
      native.text('must not be returned'); native.finish(request);
    } });
    const grant = jest.spyOn(AntigravityInteractions.prototype, 'input');
    await expect(run(value)).rejects.toThrow(FAILED);
    expect(grant).not.toHaveBeenCalled(); expect(value.replies).toEqual([]);
    expect(value.stop).toHaveBeenCalledTimes(1);
  });

  test.each(['failed-to-completed', 'duplicate-start', 'duplicate-start-after-terminal', 'duplicate-terminal', 'progress-after-terminal'])('tool lifecycle %s cannot publish successful end_turn', async kind => {
    const value = await prepared({ prompt: (request, native) => {
      native.tool();
      if (kind === 'failed-to-completed') native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: 'failed' });
      if (kind === 'duplicate-start') native.tool();
      native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: 'completed' });
      if (kind === 'duplicate-start-after-terminal') native.tool();
      if (kind === 'duplicate-terminal') native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: 'completed' });
      if (kind === 'progress-after-terminal') native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: 'in_progress' });
      native.text('private false success'); native.finish(request);
    } });
    await expect(run(value)).rejects.toThrow(FAILED);
    expect(value.stop).toHaveBeenCalledTimes(1); expect(value.replies).toEqual([]);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test.each(['failed', 'completed'])('array status [%s] cannot be coerced into a valid outcome before completed/end_turn', async status => {
    const gate = deferred(), value = await prepared({ closeGate: gate.promise, prompt: (request, native) => {
      native.tool();
      native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: [status] });
      native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: 'completed' });
      native.text('false completion'); native.finish(request);
    } });
    await expectDrainedFailure(value, gate);
  });

  test('native current_mode_update auto retires and awaits cleanup even with end_turn', async () => {
    const gate = deferred(), value = await prepared({ closeGate: gate.promise, prompt: (request, native) => {
      native.update({ sessionUpdate: 'current_mode_update', currentModeId: 'auto' });
      native.text('false completion'); native.finish(request);
    } });
    await expectDrainedFailure(value, gate);
  });

  test('native current_mode_update default is accepted during the active processor turn', async () => {
    const value = await prepared({ prompt: (request, native) => {
      native.update({ sessionUpdate: 'current_mode_update', currentModeId: 'default' });
      native.text('DEFAULT_MODE_RESULT'); native.finish(request);
    } });
    await expect(run(value)).resolves.toBe('DEFAULT_MODE_RESULT');
    expect(value.runtime.isClosed).toBe(false); expect(value.stop).not.toHaveBeenCalled();
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test.each(['name', 'kind', 'title', 'rawInput', 'args'])('same-burst pending %s mutation invalidates the captured grant and awaits cleanup', async field => {
    const gate = deferred(), value = await prepared({ closeGate: gate.promise, prompt: (request, native) => {
      const message = mcpPermission(), call = message.params!.toolCall as Record<string, unknown>;
      observePermission(native, message);
      const change = field === 'name' ? 'mcp_cockpit-memory_memory_get' : field === 'kind' ? 'execute'
        : field === 'title' ? 'Run mcp_cockpit-memory_memory_get' : { query: 'different', limit: 1 };
      native.write(message, { jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native-session', update: {
        sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, status: 'pending', [field]: change,
      } } });
      expect(native.replies).toEqual([]);
      // Keep terminal completion after the grant microtask so sealing cannot mask a stale grant.
      queueMicrotask(() => {
        native.update({ sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, status: 'completed' });
        native.text('false completion'); native.finish(request);
      });
    } });
    const grant = jest.spyOn(AntigravityInteractions.prototype, 'input');
    await expectDrainedFailure(value, gate, { mcpToolNames: [MCP_NAME, 'mcp_cockpit-memory_memory_get'] });
    expect(grant).not.toHaveBeenCalled();
  });

  test('failed tool followed by end_turn closes immediately and waits for cleanup, never returning later prose', async () => {
    const gate = deferred(), value = await prepared({ closeGate: gate.promise, prompt: (request, native) => {
      native.tool('failed'); native.text('private false success'); native.finish(request);
    } });
    const running = run(value); const checked = expect(running).rejects.toThrow(FAILED);
    let settled = false; void running.then(() => { settled = true; }, () => { settled = true; });
    try {
      await value.cleanupStarted; await nextTick(); expect(settled).toBe(false);
      expect(value.runtime.isClosed).toBe(true);
      gate.resolve(); await checked;
      expect(value.stop).toHaveBeenCalledTimes(1);
      expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
    } finally { gate.resolve(); await checked; }
  });

  test.each(['pending-tool', 'pending-permission', 'max-tokens', 'cancelled', 'empty', 'whitespace', 'thinking-only', 'pre-tool-only'])('terminal %s cannot become successful processor output', async kind => {
    const value = await prepared({ prompt: (request, native) => {
      if (kind === 'pending-tool') { native.text('preamble'); native.tool(); }
      if (kind === 'pending-permission') { const message = permission(); observePermission(native, message); native.write(message); }
      if (kind === 'whitespace') native.text(' \n\t');
      if (kind === 'thinking-only') native.text('not a result', true);
      if (kind === 'pre-tool-only') {
        native.text('not a final result'); native.tool();
        native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: 'completed' });
      }
      native.respond(request, { stopReason: kind === 'max-tokens' ? 'max_tokens' : kind === 'cancelled' ? 'cancelled' : 'end_turn' });
    } });
    await expect(run(value)).rejects.toThrow(FAILED);
    expect(value.runtime.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
    expect(value.replies).toEqual([]);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test.each(['before-config', 'during-config', 'after-config', 'during-tool', 'pending-permission', 'terminal-burst'])('cancellation %s drains before rejecting and cannot replay or grant', async kind => {
    const controller = new AbortController(), gate = deferred();
    const value = await prepared({ closeGate: gate.promise,
      hold: kind === 'during-config' ? ['session/set_config_option'] : [],
      config: kind === 'after-config' ? (request, native) => {
        native.respond(request, { configOptions: native.config().map(option => option.id === 'thought_level' ? { ...option, currentValue: 'low' } : option) });
        controller.abort();
      } : undefined,
      prompt: (request, native) => {
        native.tool();
        if (kind === 'pending-permission') { const message = permission(); observePermission(native, message); native.write(message); }
        if (kind === 'terminal-burst') {
          native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-read', status: 'completed' });
          native.text('buffered result'); native.finish(request);
        }
        controller.abort();
      },
    });
    if (kind === 'before-config') controller.abort();
    const running = run(value, { signal: controller.signal, effort: 'low' });
    const checked = expect(running).rejects.toThrow(CANCELLED);
    let settled = false; void running.then(() => { settled = true; }, () => { settled = true; });
    try {
      if (kind === 'during-config') { await value.waitForRequest('session/set_config_option'); controller.abort(); }
      await value.cleanupStarted; await nextTick(); expect(settled).toBe(false);
      gate.resolve(); await checked;
      expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(['before-config', 'during-config', 'after-config'].includes(kind) ? 0 : 1);
      expect(value.replies).toEqual([]); expect(value.stop).toHaveBeenCalledTimes(1);
    } finally { gate.resolve(); await checked; }
  });

  test.each(['native-error', 'abort'])('%s retains cleanup rejection instead of reporting ordinary failure or cancellation', async kind => {
    const gate = deferred(), controller = new AbortController();
    const value = await prepared({ closeGate: gate.promise, prompt: (request, native) => {
      if (kind === 'abort') controller.abort(); else native.fail(request, 'private native token');
    } });
    const running = run(value, { signal: controller.signal });
    const checked = expect(running).rejects.toThrow(CLEANUP_FAILED);
    try { await value.cleanupStarted; gate.reject(new Error('private cleanup token')); await checked; }
    finally { gate.resolve(); await checked; }
    expect(value.stop).toHaveBeenCalledTimes(1);
  });

  test.each([{ model: 'missing-model' }, { effort: 'max' as const }, { mcpToolNames: ['bare-name'] }])('invalid selection/admission %j closes without prompt', async selection => {
    const value = await prepared();
    await expect(run(value, selection)).rejects.toThrow(FAILED);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(0);
    expect(value.runtime.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
  });

  test('missing prepared session closes without configuring or submitting', async () => {
    const value = chatRuntime(); fixtures.push(value);
    await expect(run(value)).rejects.toThrow(FAILED);
    expect(value.requests).toEqual([]); expect(value.stop).toHaveBeenCalledTimes(1);
  });

  test.each(['foreign-text', 'foreign-permission', 'unknown-update', 'malformed', 'config-drift', 'late-text', 'late-tool', 'late-reverse', 'late-unknown', 'late-config-drift', 'late-foreign'])('same-burst %s cannot escape synchronous terminal sealing', async kind => {
    const value = await prepared({ prompt: (request, native) => {
      native.text('would otherwise succeed');
      const late = kind.startsWith('late-');
      if (late) native.finish(request);
      if (kind === 'foreign-text' || kind === 'late-foreign') native.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'private foreign' } }, 'foreign-session');
      if (kind === 'foreign-permission') native.write(permission('foreign-session'));
      if (kind === 'unknown-update' || kind === 'late-unknown') native.update({ sessionUpdate: 'unverified_private' });
      if (kind === 'malformed') native.child.stdout.write('{private invalid JSON}\n');
      if (kind === 'config-drift' || kind === 'late-config-drift') native.update({ sessionUpdate: 'config_option_update', configOptions: native.config().map(option => option.id === 'thought_level' ? { ...option, currentValue: 'low' } : option) });
      if (kind === 'late-text') native.text('private late prose');
      if (kind === 'late-tool') native.tool('completed');
      if (kind === 'late-reverse') native.write(permission());
      if (!late) native.finish(request);
    } });
    await expect(run(value)).rejects.toThrow(FAILED);
    expect(value.stop).toHaveBeenCalledTimes(1); expect(value.replies).toEqual([]);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test.each([100000, 100001])('native observer limit at %i frames is enforced before terminal success', async frames => {
    const value = await prepared({ prompt: (request, native) => {
      native.text('FRAME_RESULT');
      for (let index = 1; index < frames; index++) native.update({ sessionUpdate: 'session_info_update' });
      native.finish(request);
    } });
    if (frames === 100000) await expect(run(value)).resolves.toBe('FRAME_RESULT');
    else { await expect(run(value)).rejects.toThrow(FAILED); expect(value.stop).toHaveBeenCalledTimes(1); }
  });
});

test.each([undefined, 1, -1, '0', NaN, [], {}])('completed run_command with exit_code %j cannot succeed', async exitCode => {
  const value = await prepared({ prompt: (request, native) => {
    const message = permission(); observePermission(native, message);
    native.observed.once('reply', () => queueMicrotask(() => {
      native.update({ sessionUpdate: 'tool_call_update', toolCallId: 'native-command', status: 'completed', rawOutput: { exit_code: exitCode } });
      native.text('false success'); native.finish(request);
    }));
    native.write(message);
  } });
  await expect(run(value)).rejects.toThrow(FAILED);
  expect(value.runtime.isClosed).toBe(true);
  expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
});

test('observed native capacity error in a nominal end_turn is not successful processor output', async () => {
  const value = await prepared({ prompt: (request, native) => {
    native.text('\n\u26a0 Our servers are experiencing high traffic right now, please try again in a minute. (UNAVAILABLE (code 503): No capacity available for model synthetic-model-low on the server)\n');
    native.finish(request);
  } });
  await expect(run(value)).rejects.toThrow(FAILED);
  expect(value.runtime.isClosed).toBe(true);
  expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
});
