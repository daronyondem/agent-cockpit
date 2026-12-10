jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'), resolveAntigravityChatRuntime: jest.fn(),
}));
jest.mock('../src/services/backends/antigravityNativeHelper', () => ({
  ...jest.requireActual('../src/services/backends/antigravityNativeHelper'), resolveAntigravityNativeHelper: jest.fn(),
}));

import fs from 'fs/promises';
import path from 'path';
import WebSocket from 'ws';
import type { AntigravityRuntimeFactory, CliProfile } from '../src/types';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { ChatService } from '../src/services/chatService';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';
import { chatCandidate, chatRuntime, deferred, nextTick, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

let env: ChatRouterEnv;
let adapter: AntigravityAdapter;
let sessions: AntigravitySessions;
let start: jest.MockedFunction<AntigravityRuntimeFactory>;
let profile: CliProfile;
let fixtures: ChatRuntimeFixture[];
let nextRuntime: Parameters<typeof chatRuntime>[1];
const resolver = jest.mocked(resolveAntigravityChatRuntime);
const helper = jest.mocked(resolveAntigravityNativeHelper);

beforeEach(async () => {
  fixtures = []; nextRuntime = {};
  resolver.mockReset().mockImplementation(async options => chatCandidate(options));
  helper.mockReset().mockResolvedValue({ path: '/synthetic/helper', identity: 'fixture', sha256: 'not-launchable' });
  env = await createChatRouterEnv();
  profile = { id: 'antigravity-fixture', name: 'Synthetic local chat', harness: 'antigravity', authMode: 'account',
    command: '/synthetic/agy', createdAt: '', updatedAt: '' };
  start = jest.fn(async (candidate, _signal, own) => {
    const native = chatRuntime(candidate, nextRuntime); fixtures.push(native); own(native.runtime); return native.runtime;
  });
  sessions = new AntigravitySessions(start); adapter = new AntigravityAdapter({ sessions, workingDir: env.tmpDir });
  env.backendRegistry.register(adapter);
  const settings = await env.chatService.getSettings();
  await env.chatService.saveSettings({ ...settings, cliProfiles: [...(settings.cliProfiles || []), profile] });
});
afterEach(async () => { await adapter.shutdown().catch(() => {}); await destroyChatRouterEnv(env); });

const conversation = () => env.chatService.createConversation('Antigravity fixture', env.tmpDir, 'antigravity', 'native-model', 'low', profile.id);
const frame = (ws: WebSocket, matches: (event: any) => boolean): Promise<any> => new Promise(resolve => {
  const listener = (data: WebSocket.RawData) => {
    const event = JSON.parse(String(data));
    if (matches(event)) { ws.off('message', listener); resolve(event); }
  };
  ws.on('message', listener);
});
async function send(id: string, content: string) {
  env.wsFns.clearBuffer(id);
  const ws = await env.connectWs(id), reading = env.readWsEvents(ws, 10_000);
  const response = await env.request('POST', `/api/chat/conversations/${id}/message`, { content });
  expect(response.status).toBe(200);
  const events = await reading;
  expect(events.filter(event => event.type === 'done')).toHaveLength(1);
  return events;
}

describe('Antigravity in-process HTTP/WS durable chat integration', () => {
  test('HTTP text turns stream through WS, persist native identity and resume fresh without replay or double usage', async () => {
    const conv = await conversation();
    const first = await send(conv.id, 'first explicit request');
    expect(first.some(event => event.type === 'assistant_message' && event.message.content === 'SYNTHETIC_ANSWER')).toBe(true);
    const savedFirst = (await env.chatService.getConversation(conv.id))!;
    expect(savedFirst.externalSessionId).toBe('native-session'); expect(savedFirst.cliProfileId).toBe(profile.id);
    expect(savedFirst.model).toBe('native-model'); expect(savedFirst.effort).toBe('low');
    await sessions.evictIdle(0);
    const second = await send(conv.id, 'second explicit request');
    expect(second.filter(event => event.type === 'usage')).toHaveLength(1);
    expect(fixtures[1].requests[0]).toMatchObject({ method: 'session/resume', params: { sessionId: 'native-session', cwd: env.tmpDir, mcpServers: [] } });
    expect(fixtures[1].requests.at(-1)?.params?.prompt).toEqual([{ type: 'text', text: 'second explicit request' }]);
    expect(JSON.stringify(fixtures[1].requests)).not.toContain('first explicit request');
    const restored = new ChatService(env.tmpDir, { defaultWorkspace: env.tmpDir, backendRegistry: env.backendRegistry }); await restored.initialize();
    const saved = (await restored.getConversation(conv.id))!;
    expect(saved.externalSessionId).toBe('native-session');
    expect(saved.messages.filter(message => message.role === 'assistant').map(message => message.content)).toEqual(['SYNTHETIC_ANSWER', 'SYNTHETIC_ANSWER']);
    expect(saved.messages.filter(message => message.role === 'user').map(message => message.content)).toEqual(['first explicit request', 'second explicit request']);
    expect(saved.usage).toMatchObject({ inputTokens: 20, outputTokens: 8, cacheReadTokens: 6, cacheWriteTokens: 4, costUsd: 0, costSource: 'none' });
    expect(saved.usage?.estimatedCostUsd).toBeUndefined();
    expect(start).toHaveBeenCalledTimes(2);
    expect((await env.request('GET', '/api/chat/active-streams')).body.ids).not.toContain(conv.id);
  });

  test('passive build/helper failure rejects before storing a user message or starting any native runtime', async () => {
    const conv = await conversation(); helper.mockRejectedValueOnce(new Error('Reviewed native helper is unavailable'));
    const response = await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'must not start' });
    expect(response.status).toBe(400); expect(response.body.error).toContain('helper');
    expect(start).not.toHaveBeenCalled();
    expect((await env.chatService.getConversation(conv.id))!.messages).toEqual([]);
    expect((await env.request('GET', '/api/chat/active-streams')).body.ids).not.toContain(conv.id);
  });

  test('explicit wire null clears saved effort before native configure and survives fresh persisted reload', async () => {
    const conv = await conversation(); await send(conv.id, 'use saved low');
    expect(fixtures[0].runtime.session!.configOptions.find(option => option.id === 'thought_level')!.currentValue).toBe('low');
    env.wsFns.clearBuffer(conv.id); const ws = await env.connectWs(conv.id), reading = env.readWsEvents(ws, 10_000);
    const response = await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'native default', effort: null });
    expect(response.status).toBe(200); await reading;
    expect(fixtures.at(-1)!.runtime.session!.configOptions.find(option => option.id === 'thought_level')!.currentValue).toBe('high');
    expect((await env.chatService.getConversation(conv.id))!.effort).toBeUndefined();
    const restored = new ChatService(env.tmpDir, { defaultWorkspace: env.tmpDir, backendRegistry: env.backendRegistry }); await restored.initialize();
    expect((await restored.getConversation(conv.id))!.effort).toBeUndefined();
    expect(fixtures.flatMap(native => native.requests).filter(request => request.method === 'session/prompt')).toHaveLength(2);
  });

  test('unsupported uploads and native goals fail without a prompt or altered history', async () => {
    const conv = await conversation(), root = path.join(env.chatService.artifactsDir, conv.id);
    await fs.mkdir(root, { recursive: true }); await fs.writeFile(path.join(root, 'notes.txt'), 'synthetic upload');
    expect((await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'read upload', attachments: [{ name: 'notes.txt' }] })).status).toBe(400);
    const goal = `/api/chat/conversations/${conv.id}/goal`;
    for (const [method, route, body] of [['GET', goal], ['POST', goal, { objective: 'unverified goal' }],
      ['POST', `${goal}/resume`, {}], ['POST', `${goal}/pause`, {}], ['DELETE', goal]] as const) {
      const response = await env.request(method, route, body); expect(response.status).toBe(400); expect(response.body.error).toMatch(/not support/i);
    }
    expect(start).not.toHaveBeenCalled(); expect((await env.chatService.getConversation(conv.id))!.messages).toEqual([]);
  });

  test('question generation survives reconnect and stale/native/duplicate inputs never become prompts', async () => {
    nextRuntime = { prompt: (_request, native) => native.write(question()) };
    const conv = await conversation(), ws = await env.connectWs(conv.id);
    const questionFrame = frame(ws, event => event.type === 'tool_activity' && event.isQuestion);
    expect((await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'ask synthetic question' })).status).toBe(200);
    const card = await questionFrame; ws.close();
    const reconnected = new WebSocket(`${env.baseUrl.replace(/^http/, 'ws')}/api/chat/conversations/${conv.id}/ws`);
    const replayed = frame(reconnected, event => event.type === 'tool_activity' && event.id === card.id);
    const reading = env.readWsEvents(reconnected, 10_000);
    expect(await replayed).toMatchObject({ id: card.id, decisionBound: true });
    const input = (decisionId?: string, text = 'Square') => env.request('POST', `/api/chat/conversations/${conv.id}/input`, { text, decisionId, streamActive: true });
    expect((await input('native-question')).status).toBe(409);
    expect((await input('antigravity:stale-generation')).status).toBe(409);
    expect((await input()).status).toBe(409);
    expect((await input(card.id, 'unrendered correction')).status).toBe(409);
    expect((await input(card.id)).status).toBe(200);
    expect((await input(card.id)).status).toBe(409);
    fixtures[0].text('ANSWER_SQUARE'); fixtures[0].finish(await fixtures[0].waitForRequest('session/prompt'));
    const events = await reading;
    expect(events.some(event => event.type === 'tool_activity' && event.id === card.id && event.decisionBound)).toBe(true);
    expect(events.some(event => event.type === 'assistant_message' && event.message.content === 'ANSWER_SQUARE')).toBe(true);
    expect((await input(card.id)).status).toBe(409);
    expect(fixtures[0].requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
    expect(fixtures[0].replies[0].result).toEqual({ action: 'accept', content: { q1: '1' } });
    expect((await env.chatService.getConversation(conv.id))!.messages.filter(message => message.role === 'user')).toHaveLength(1);
  });

  test.each(['configuration', 'tool'])('HTTP Stop during %s awaits drain, keeps queued follow-ups and never replays work', async when => {
    const gate = deferred();
    nextRuntime = { closeGate: gate.promise, ...(when === 'configuration'
      ? { hold: ['session/set_config_option'] } : { prompt: (_request: unknown, native: ChatRuntimeFixture) => native.tool() }) };
    const conv = await conversation(), ws = await env.connectWs(conv.id), reading = env.readWsEvents(ws, 10_000);
    await env.request('PUT', `/api/chat/conversations/${conv.id}/queue`, { queue: [{ content: 'saved follow-up' }] });
    expect((await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'interrupted request' })).status).toBe(200);
    await nextTick(); const native = fixtures[0];
    await native.waitForRequest(when === 'configuration' ? 'session/set_config_option' : 'session/prompt');
    try {
      expect((await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'healthy overlap' })).status).toBe(409);
      const stop = env.request('POST', `/api/chat/conversations/${conv.id}/abort`, {});
      await native.cleanupStarted; let stopped = false; void stop.then(() => { stopped = true; });
      await nextTick(); expect(stopped).toBe(false);
      gate.resolve(); expect((await stop).body.aborted).toBe(true);
      const events = await reading;
      expect(events.filter(event => event.type === 'done')).toHaveLength(1);
      expect(events.some(event => event.type === 'usage')).toBe(false);
      expect(native.requests.filter(request => request.method === 'session/prompt')).toHaveLength(when === 'configuration' ? 0 : 1);
      expect((await env.request('GET', `/api/chat/conversations/${conv.id}/queue`)).body.queue).toEqual([{ content: 'saved follow-up' }]);
      nextRuntime = {};
      await send(conv.id, 'new explicit turn');
      expect(fixtures[1].requests[0].method).toBe('session/resume');
      expect(JSON.stringify(fixtures[1].requests)).not.toContain('interrupted request');
    } finally { gate.resolve(); await reading; }
  });

  test.each(['reset', 'archive', 'delete'])('%s waits for native cleanup before mutating durable state and blocks concurrent sends', async action => {
    const gate = deferred(); nextRuntime = { closeGate: gate.promise };
    const conv = await conversation(); await send(conv.id, 'persisted first turn');
    const before = (await env.chatService.getConversation(conv.id))!;
    const route = `/api/chat/conversations/${conv.id}${action === 'delete' ? '' : `/${action}`}`;
    const pending = env.request(action === 'delete' ? 'DELETE' : action === 'archive' ? 'PATCH' : 'POST', route, action === 'delete' ? undefined : {});
    try {
      await fixtures[0].cleanupStarted;
      let completed: unknown; void pending.then(response => { completed = response; }); await nextTick(); expect(completed).toBeUndefined();
      const during = (await env.chatService.getConversation(conv.id))!;
      expect(during.sessionNumber).toBe(before.sessionNumber); expect(during.externalSessionId).toBe(before.externalSessionId);
      expect(during.archived).not.toBe(true); expect(during.messages).toEqual(before.messages);
      const blocked = await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'must wait' });
      expect(blocked.status).toBe(503); expect(blocked.headers['retry-after']).toBe('1');
      expect(start).toHaveBeenCalledTimes(1);
      gate.resolve(); expect((await pending).status).toBe(200);
      const after = await env.chatService.getConversation(conv.id);
      if (action === 'delete') expect(after).toBeNull();
      if (action === 'archive') expect(after?.archived).toBe(true);
      if (action === 'reset') { expect(after?.sessionNumber).toBe(before.sessionNumber + 1); expect(after?.externalSessionId).toBeFalsy(); expect(after?.messages).toEqual([]); }
      expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
    } finally { gate.resolve(); await pending; }
  });

  test('failed cleanup preserves history and admission barriers across reset/archive/delete and further turns', async () => {
    const gate = deferred(); nextRuntime = { closeGate: gate.promise };
    try {
      const conv = await conversation(); await send(conv.id, 'saved history');
      const other = await conversation();
      await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
      const memorySpy = jest.spyOn(env.memoryMcp, 'issueMemoryMcpSession');
      const before = (await env.chatService.getConversation(conv.id))!;
      const reset = env.request('POST', `/api/chat/conversations/${conv.id}/reset`, {});
      await fixtures[0].cleanupStarted; gate.reject(new Error('private cleanup failure'));
      expect((await reset).status).toBe(500);
      expect((await env.request('PATCH', `/api/chat/conversations/${conv.id}/archive`)).status).toBe(500);
      expect((await env.request('DELETE', `/api/chat/conversations/${conv.id}`)).status).toBe(500);
      const blocked = await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'blocked replacement' });
      expect(blocked.status).toBe(503);
      expect(blocked.headers['retry-after']).toBeUndefined();
      expect(blocked.body.error).toMatch(/cleanup failed/);
      const otherBlocked = await env.request('POST', `/api/chat/conversations/${other.id}/message`, { content: 'other conversation blocked' });
      expect(otherBlocked.status).toBe(503);
      expect(memorySpy).not.toHaveBeenCalled();
      const retained = (await env.chatService.getConversation(conv.id))!;
      expect(retained.messages).toEqual(before.messages); expect(retained.sessionNumber).toBe(before.sessionNumber);
      expect(retained.archived).not.toBe(true); expect(retained.externalSessionId).toBe(before.externalSessionId);
      expect((await env.chatService.getConversation(other.id))!.messages).toEqual([]);
      expect((await env.request('GET', `/api/chat/cli-profiles/${profile.id}/metadata`)).status).toBe(503);
      expect((await env.request('POST', `/api/chat/cli-profiles/${profile.id}/test`, {})).body.result).toMatchObject({
        authenticated: null, status: 'error', antigravity: { reason: 'cleanup-failed' },
      });
      expect(start).toHaveBeenCalledTimes(1);
    } finally { gate.resolve(); }
  });

  test('permanent adapter shutdown rejects HTTP chat preflight with 503 before persisting messages or minting MCP tokens', async () => {
    const conv = await conversation();
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
    const memorySpy = jest.spyOn(env.memoryMcp, 'issueMemoryMcpSession');
    await adapter.shutdown({ permanent: true });
    const response = await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'after permanent shutdown' });
    expect(response.status).toBe(503);
    expect(response.headers['retry-after']).toBeUndefined();
    expect(response.body.error).toMatch(/admission is closed/);
    expect(memorySpy).not.toHaveBeenCalled();
    expect((await env.chatService.getConversation(conv.id))!.messages).toEqual([]);
    expect(start).not.toHaveBeenCalled();
  });

  test('governs MCP writes, refreshes AGENTS.md and instructions, denies disabled/stale MCP cards, and revokes/rotates tokens across restart/reset/archive/delete/shutdown', async () => {
    const workspace = path.join(env.tmpDir, 'governed-workspace');
    await fs.mkdir(workspace, { recursive: true });
    await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Version 1\nUse prefix V1.\n');
    await fs.writeFile(path.join(workspace, 'doc.md'), '# Synthetic KB Doc\nBody with AGY_KB_INGEST_42.\n');
    const settings = await env.chatService.getSettings();
    const memoryProfile: CliProfile = { id: 'mock-memory-processor', name: 'Mock Memory CLI', harness: 'claude-code',
      authMode: 'account', createdAt: '', updatedAt: '' };
    await env.chatService.saveSettings({
      ...settings,
      cliProfiles: [...(settings.cliProfiles || []), memoryProfile],
      memory: { cliProfileId: memoryProfile.id },
    });
    env.mockBackend._oneShotImpl = async () => JSON.stringify({
      action: 'saved',
      filename: 'governed-rule.md',
      entry: '---\nname: governed_rule\ndescription: Synthetic governed rule\ntype: project\n---\n\nSynthetic governed code AGY_MEM_NOTE_42.\n',
    });

    const conv = await env.chatService.createConversation('Governed MCP fixture', workspace, 'antigravity', 'native-model', 'low', profile.id);
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
    await env.chatService.setWorkspaceKbEnabled(conv.workspaceId, true);
    await env.chatService.setWorkspaceInstructions(conv.workspaceId, 'Workspace instruction V1');
    const previousPort = process.env.PORT;
    process.env.PORT = String((env.server.address() as { port: number }).port);
    try {
      const mcpRequest = (id: string, name: string, args: Record<string, unknown>) => ({
        jsonrpc: '2.0' as const, id, method: 'session/request_permission', params: {
          sessionId: 'native-session',
          toolCall: { sessionUpdate: 'tool_call', toolCallId: `call-${id}`, name, kind: 'other', status: 'pending', title: `Run ${name}`, args, rawInput: args },
          options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }],
        },
      });

      // Turn 1: render MCP permission, approve governed memory_note + kb_ingest over real HTTP MCP endpoints, verify stale decisionId 409.
      nextRuntime = { prompt: (_request, native) => native.write(mcpRequest('p1', 'mcp_agent-cockpit-memory_memory_note', { content: 'Save AGY_MEM_NOTE_42', type: 'project' })) };
      const ws1 = await env.connectWs(conv.id);
      const cardPromise = frame(ws1, event => event.type === 'tool_activity' && event.isQuestion);
      const reading1 = env.readWsEvents(ws1, 10_000);
      expect((await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'save note' })).status).toBe(200);
      const card1 = await cardPromise;
      const issuedMem1 = env.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId);
      const issuedKb1 = env.kbSearchMcp.issueKbSearchSession(conv.id, conv.workspaceId);
      expect((await env.request('POST', `/api/chat/conversations/${conv.id}/input`, { text: 'Allow', decisionId: card1.id, streamActive: true })).status).toBe(200);
      const noteRes = await fetch(`${env.baseUrl}/api/chat/mcp/memory/notes`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-memory-token': issuedMem1.token },
        body: JSON.stringify({ content: 'Save AGY_MEM_NOTE_42', type: 'project' }),
      });
      expect(noteRes.status).toBe(200);
      const ingestRes = await fetch(`${env.baseUrl}/api/chat/mcp/kb-search/call`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-kb-search-token': issuedKb1.token },
        body: JSON.stringify({ tool: 'kb_ingest', arguments: { file_path: path.join(workspace, 'doc.md') } }),
      });
      expect(ingestRes.status).toBe(200);
      expect(await ingestRes.json()).toMatchObject({ ok: true, filename: 'doc.md' });
      fixtures[0].text('SAVED_OK'); fixtures[0].finish(await fixtures[0].waitForRequest('session/prompt'));
      await reading1;
      expect((await env.request('POST', `/api/chat/conversations/${conv.id}/input`, { text: 'Allow', decisionId: card1.id, streamActive: true })).status).toBe(409);
      expect((await env.chatService.searchWorkspaceMemory(conv.workspaceId, { query: 'AGY_MEM_NOTE_42' }))).toHaveLength(1);

      // Workspace governance: disabling Memory and KB returns 403 on existing tokens and strips MCP tool admission on next turn.
      await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, false);
      await env.chatService.setWorkspaceKbEnabled(conv.workspaceId, false);
      expect((await fetch(`${env.baseUrl}/api/chat/mcp/memory/search`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-memory-token': issuedMem1.token },
        body: JSON.stringify({ query: 'AGY_MEM_NOTE_42' }),
      })).status).toBe(403);
      expect((await fetch(`${env.baseUrl}/api/chat/mcp/kb-search/call`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-kb-search-token': issuedKb1.token },
        body: JSON.stringify({ tool: 'list_documents', arguments: {} }),
      })).status).toBe(403);

      nextRuntime = { prompt: (_request, native) => {
        native.write(mcpRequest('p-disabled', 'mcp_agent-cockpit-kb-search_list_documents', {}));
      } };
      const deniedEvents = await send(conv.id, 'attempt disabled tool');
      expect(deniedEvents.some(event => event.type === 'tool_activity' && event.isQuestion)).toBe(false);
      expect(deniedEvents.some(event => event.type === 'error' && event.source === 'backend')).toBe(true);
      expect(fixtures[1].runtime.isClosed).toBe(true);
      expect(fixtures[1].stop).toHaveBeenCalledTimes(1);

      // Warm a healthy cached runtime, verify reuse when AGENTS.md is unchanged, then edit AGENTS.md on disk and verify session/resume rotation.
      nextRuntime = {};
      await send(conv.id, 'warm cached runtime');
      expect(fixtures).toHaveLength(3);
      await send(conv.id, 'reuses cached runtime when AGENTS.md is unchanged');
      expect(fixtures).toHaveLength(3);
      await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Version 2\nUse prefix V2.\n');
      await send(conv.id, 'after AGENTS.md edit');
      expect(fixtures).toHaveLength(4);
      expect(fixtures[3].requests[0].method).toBe('session/resume');

      // Re-enable Memory & KB, verify graceful chatShutdown revokes tokens, and restart router on a new port with persisted data.
      await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
      await env.chatService.setWorkspaceKbEnabled(conv.workspaceId, true);
      const beforeShutdownMem = env.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId).token;
      const beforeShutdownKb = env.kbSearchMcp.issueKbSearchSession(conv.id, conv.workspaceId).token;
      await env.chatShutdown();
      expect((await fetch(`${env.baseUrl}/api/chat/mcp/memory/search`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-memory-token': beforeShutdownMem },
        body: JSON.stringify({ query: 'AGY_MEM_NOTE_42' }),
      })).status).toBe(401);
      expect((await fetch(`${env.baseUrl}/api/chat/mcp/kb-search/call`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-kb-search-token': beforeShutdownKb },
        body: JSON.stringify({ tool: 'list_documents', arguments: {} }),
      })).status).toBe(401);

      const savedTmpDir = env.tmpDir;
      await adapter.shutdown();
      await destroyChatRouterEnv(env, { keepTmpDir: true });
      env = await createChatRouterEnv({ tmpDir: savedTmpDir, configureDefaultCli: false });
      const restartedPort = (env.server.address() as { port: number }).port;
      process.env.PORT = String(restartedPort);
      sessions = new AntigravitySessions(start);
      adapter = new AntigravityAdapter({ sessions, workingDir: env.tmpDir });
      env.backendRegistry.register(adapter);
      await env.chatService.setWorkspaceInstructions(conv.workspaceId, 'Workspace instruction V2');

      await send(conv.id, 'turn after restart');
      const restartedInit = fixtures.at(-1)!.requests[0];
      expect(restartedInit.method).toBe('session/resume');
      expect(JSON.stringify(restartedInit.params?.mcpServers)).toContain(`http://127.0.0.1:${restartedPort}/api/chat/mcp/`);
      expect(JSON.stringify(restartedInit.params)).toContain('Workspace instruction V2');

      // Reset, archive, and delete each revoke both Memory and KB tokens.
      const checkRevoked = async (memToken: string, kbToken: string) => {
        expect((await fetch(`${env.baseUrl}/api/chat/mcp/memory/search`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-memory-token': memToken },
          body: JSON.stringify({ query: 'AGY_MEM_NOTE_42' }),
        })).status).toBe(401);
        expect((await fetch(`${env.baseUrl}/api/chat/mcp/kb-search/call`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-kb-search-token': kbToken },
          body: JSON.stringify({ tool: 'list_documents', arguments: {} }),
        })).status).toBe(401);
      };

      const resetMem = env.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId).token;
      const resetKb = env.kbSearchMcp.issueKbSearchSession(conv.id, conv.workspaceId).token;
      expect((await env.request('POST', `/api/chat/conversations/${conv.id}/reset`, {})).status).toBe(200);
      await checkRevoked(resetMem, resetKb);

      const archiveMem = env.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId).token;
      const archiveKb = env.kbSearchMcp.issueKbSearchSession(conv.id, conv.workspaceId).token;
      expect(archiveMem).not.toBe(resetMem);
      expect(archiveKb).not.toBe(resetKb);
      expect((await env.request('PATCH', `/api/chat/conversations/${conv.id}/archive`, {})).status).toBe(200);
      await checkRevoked(archiveMem, archiveKb);
      expect((await env.request('PATCH', `/api/chat/conversations/${conv.id}/restore`, {})).status).toBe(200);

      const deleteMem = env.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId).token;
      const deleteKb = env.kbSearchMcp.issueKbSearchSession(conv.id, conv.workspaceId).token;
      expect((await env.request('DELETE', `/api/chat/conversations/${conv.id}`)).status).toBe(200);
      await checkRevoked(deleteMem, deleteKb);
    } finally {
      if (previousPort === undefined) delete process.env.PORT;
      else process.env.PORT = previousPort;
    }
  });
});
