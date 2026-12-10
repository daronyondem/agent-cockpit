import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';
import type { AntigravityRpcMessage, AntigravityRuntimeCandidate, AntigravityRuntimeOptions, StreamEvent } from '../../../src/types';
import { AntigravityNativeRuntime } from '../../../src/services/backends/antigravityNativeRuntime';
import type { AntigravityProcessScope } from '../../../src/services/backends/antigravityProcess';

export function deferred<Value = void>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Value>((accept, decline) => { resolve = accept; reject = decline; });
  return { promise, resolve, reject };
}

export function chatCandidate(options?: AntigravityRuntimeOptions): AntigravityRuntimeCandidate {
  return {
    command: '/synthetic/agy', args: ['--acp'], cwd: options?.cwd || '/synthetic', env: {},
    executable: { path: '/synthetic/agy', sha256: 'synthetic-not-launchable', identity: 'fixture' },
    fingerprint: JSON.stringify([options?.profile.id, options?.cwd, options?.workspaceId, options?.contextKey]),
    launchPolicy: 'blocked-unverified-update-policy',
  };
}

export const chatCatalog = () => [
  { id: 'model', type: 'select', currentValue: 'native-model', options: [{ value: 'native-model', name: 'Native model' }] },
  { id: 'thought_level', type: 'select', currentValue: 'high', options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] },
  { id: 'mode', type: 'select', currentValue: 'default', options: [{ value: 'default', name: 'Default' }] },
];

export const completedTurn = () => ({ stopReason: 'end_turn', usage: {
  inputTokens: 10, outputTokens: 4, cachedReadTokens: 3, cachedWriteTokens: 2, thoughtTokens: 2, totalTokens: 19,
} });

export function question(sessionId = 'native-session', id = 'native-question'): AntigravityRpcMessage {
  return { jsonrpc: '2.0', id, method: 'elicitation/create', params: { sessionId, toolCallId: 'native-question-tool',
    mode: 'form', message: 'The agent has a question.', requestedSchema: { type: 'object', properties: {
      q1: { type: 'string', title: 'Choose a synthetic shape', oneOf: [{ const: '1', title: 'Square' }, { const: '2', title: 'Circle' }] },
      q1_other: { type: 'string', title: 'Other', description: 'Optional free-form answer to: Choose a synthetic shape' },
    } } } };
}

export function permission(sessionId = 'native-session'): AntigravityRpcMessage {
  return { jsonrpc: '2.0', id: 'native-permission', method: 'session/request_permission', params: { sessionId,
    toolCall: { sessionUpdate: 'tool_call', toolCallId: 'native-command', name: 'run_command', kind: 'execute', status: 'pending',
      title: '/usr/bin/printf SYNTHETIC', rawInput: { CommandLine: '/usr/bin/printf SYNTHETIC' } },
    options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }],
  } };
}

/** Real runtime and ACP transport over memory-only pipes; no executable is launched. */
export function chatRuntime(candidate = chatCandidate(), options: {
  sessionId?: string;
  model?: string;
  catalog?: ReturnType<typeof chatCatalog>;
  nativeImage?: boolean;
  hold?: readonly string[];
  closeGate?: Promise<void>;
  prompt?: (request: AntigravityRpcMessage, fixture: ChatRuntimeFixture) => void;
  config?: (request: AntigravityRpcMessage, fixture: ChatRuntimeFixture) => void;
} = {}) {
  const sessionId = options.sessionId || 'native-session';
  const child = Object.assign(new EventEmitter(), { pid: 41234, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const cleanupStarted = deferred();
  const stop = jest.fn(async () => {
    cleanupStarted.resolve();
    try { await options.closeGate; }
    finally { child.emit('close', 0, null); }
  });
  const runtime = new AntigravityNativeRuntime(candidate, child as unknown as ChildProcess, { stop } as unknown as AntigravityProcessScope);
  const requests: AntigravityRpcMessage[] = [], replies: AntigravityRpcMessage[] = [];
  const observed = new EventEmitter();
  let catalog = (options.catalog || chatCatalog()).map(option => option.id === 'model' && options.model
    ? { ...option, currentValue: options.model, options: [{ value: options.model, name: 'Native image model' }] } : option);
  const write = (...frames: AntigravityRpcMessage[]) => child.stdout.write(frames.map(frame => JSON.stringify(frame) + '\n').join(''));
  const respond = (request: AntigravityRpcMessage, result: unknown) => write({ jsonrpc: '2.0', id: request.id, result });
  const fail = (request: AntigravityRpcMessage, message = 'private account details') => write({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message } });
  const update = (value: Record<string, unknown>, owner = sessionId) => write({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: owner, update: value } });
  const text = (value: string, thought = false) => update({ sessionUpdate: thought ? 'agent_thought_chunk' : 'agent_message_chunk', content: { type: 'text', text: value } });
  const tool = (status = 'in_progress') => update({ sessionUpdate: 'tool_call', toolCallId: 'native-read', kind: 'read', title: 'Read synthetic.txt', status });
  const waitForRequest = (method: string, ordinal = 1): Promise<AntigravityRpcMessage> => {
    const existing = requests.filter(request => request.method === method)[ordinal - 1];
    if (existing) return Promise.resolve(existing);
    return new Promise(resolve => {
      const listener = () => {
        const found = requests.filter(request => request.method === method)[ordinal - 1];
        if (found) { observed.off('request', listener); resolve(found); }
      };
      observed.on('request', listener);
    });
  };
  const fixture = { runtime, child, stop, requests, replies, observed, cleanupStarted: cleanupStarted.promise,
    write, respond, fail, update, text, tool, waitForRequest,
    finish: (request: AntigravityRpcMessage) => respond(request, completedTurn()),
    config: () => structuredClone(catalog),
  };
  child.stdin.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString().trim().split('\n')) {
      const request = JSON.parse(line) as AntigravityRpcMessage;
      if (!request.method) { replies.push(request); observed.emit('reply', request); continue; }
      requests.push(request); observed.emit('request', request);
      queueMicrotask(() => {
        if (runtime.isClosed || options.hold?.includes(request.method!)) return;
        switch (request.method) {
          case 'initialize':
            respond(request, { protocolVersion: 1, agentInfo: { version: '1.5.9' }, agentCapabilities: {
             _meta: { antigravity: { systemPrompt: { append: true } } },
              promptCapabilities: { image: options.nativeImage === true },
            } }); break;
          case 'session/new': case 'session/resume':
            respond(request, { sessionId: request.params?.sessionId || sessionId, configOptions: catalog }); break;
          case 'session/set_config_option':
            if (options.config) { options.config(request, fixture); break; }
            catalog = catalog.map(option => option.id === request.params?.configId
              ? { ...option, currentValue: String(request.params?.value) } : option);
            respond(request, { configOptions: catalog }); break;
          case 'session/prompt':
            if (options.prompt) { options.prompt(request, fixture); break; }
            text('SYNTHETIC_ANSWER'); fixture.finish(request); break;
          default: fail(request, 'Unimplemented synthetic RPC');
        }
      });
    }
  });
  return fixture;
}

export type ChatRuntimeFixture = ReturnType<typeof chatRuntime>;

export async function collect(stream: AsyncGenerator<StreamEvent>): Promise<StreamEvent[]> {
  const events: StreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

export const nextTick = () => new Promise<void>(resolve => setImmediate(resolve));
