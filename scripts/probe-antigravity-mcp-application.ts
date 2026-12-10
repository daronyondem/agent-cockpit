import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { spawnSync } from 'child_process';
import { setTimeout as delay } from 'timers/promises';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { CliProfile, McpServerConfig } from '../src/types';
import type { ChatRouterEnv } from '../test/helpers/chatEnv';
import { ANTIGRAVITY_CHAT_SHA256, assertAntigravityChatTurn, cleanupAntigravityChatProbe } from './probe-antigravity-chat';

export const ANTIGRAVITY_APPLICATION_SEARCHES = [
  { server: 'agent-cockpit-memory', name: 'mcp_agent-cockpit-memory_memory_search', query: 'cockpit synthetic memory lookup' },
  { server: 'agent-cockpit-kb-search', name: 'mcp_agent-cockpit-kb-search_search_topics', query: 'cockpit synthetic knowledge lookup' },
] as const;

export function validateAntigravityMcpApplicationProbe(
  env: NodeJS.ProcessEnv,
  platform: string,
  arch: string,
  nodeVersion: string,
): 'search' | 'governed' {
  assert.equal(env.ANTIGRAVITY_MCP_APPLICATION_PROBE, '1', 'Set ANTIGRAVITY_MCP_APPLICATION_PROBE=1 for native saved-login search');
  assert.equal(platform, 'darwin');
  assert.equal(arch, 'arm64');
  assert.match(nodeVersion, /^v26\./, 'Use Node 26 matching the fixture SQLite binary');
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined, 'Native acceptance must not use updater test mode');
  const scope = env.ANTIGRAVITY_MCP_SCOPE ?? 'search';
  assert.ok(scope === 'search' || scope === 'governed', 'Unknown ANTIGRAVITY_MCP_SCOPE');
  return scope;
}

/** The complete rendered name and JSON define this probe's grant, never a substring or native ID. */
export function antigravityMcpApplicationPermission(frame: BrowserStreamFrame): { decisionId: string; name: string } | undefined {
  if (frame.type !== 'tool_activity' || !frame.isQuestion) return;
  assert.equal(frame.tool, 'AskUserQuestion');
  assert.equal(frame.decisionBound, true);
  assert.ok(typeof frame.id === 'string' && frame.id.length > 0);
  assert.equal(frame.questions?.length, 1);
  const question = frame.questions![0];
  assert.deepEqual(question.options, [{ label: 'Allow' }, { label: 'Deny' }]);
  assert.equal(question.allowFreeform, false);
  const lines = question.question.split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'Allow this MCP tool once?');
  const search = ANTIGRAVITY_APPLICATION_SEARCHES.find(item => item.name === lines[1]);
  assert.ok(search, 'Unexpected rendered native MCP name');
  const args: unknown = JSON.parse(lines[2]);
  assert.ok(args && typeof args === 'object' && !Array.isArray(args));
  const input = args as Record<string, unknown>;
  assert.equal(input.query, search.query);
  assert.equal(input.limit, 1);
  assert.ok(Object.keys(input).every(key => ['query', 'limit', 'toolSummary'].includes(key)));
  if (Object.hasOwn(input, 'toolSummary')) {
    assert.ok(typeof input.toolSummary === 'string' && input.toolSummary.length <= 500 && !/[\x00-\x1f\x7f]/.test(input.toolSummary));
  }
  return { decisionId: frame.id, name: search.name };
}

/** Observe application-issued config only, not credentials or native transcripts. Tokens stay in this process. */
export function antigravityMcpApplicationTokens(servers: readonly McpServerConfig[], baseUrl: string): { memory: string; kb: string } {
  assert.equal(servers.length, 2, 'Unexpected application MCP server');
  const tokens: Partial<{ memory: string; kb: string }> = {};
  for (const server of servers) {
    assert.equal(server.command, 'node');
    const memory = server.name === 'agent-cockpit-memory';
    assert.ok(memory || server.name === 'agent-cockpit-kb-search');
    const key = memory ? 'memory' : 'kb';
    assert.equal(tokens[key], undefined, 'Duplicate application MCP server');
    assert.deepEqual(server.args, [path.resolve(__dirname, memory ? '../src/services/memoryMcp/stub.cjs' : '../src/services/kbSearchMcp/stub.cjs')]);
    const variables = new Map(server.env?.map(item => [item.name, item.value]));
    assert.equal(variables.size, memory ? 3 : 2);
    assert.equal(server.env?.length, variables.size);
    assert.equal(variables.get(memory ? 'MEMORY_SEARCH_ENDPOINT' : 'KB_SEARCH_ENDPOINT'),
      `${baseUrl}/api/chat/mcp/${memory ? 'memory/search' : 'kb-search/call'}`);
    if (memory) assert.equal(variables.get('MEMORY_ENDPOINT'), `${baseUrl}/api/chat/mcp/memory/notes`);
    const token = variables.get(memory ? 'MEMORY_TOKEN' : 'KB_SEARCH_TOKEN');
    assert.ok(typeof token === 'string' && /^[a-f0-9]{48}$/.test(token), 'Missing application-issued session token');
    tokens[key] = token;
  }
  assert.ok(tokens.memory && tokens.kb);
  return { memory: tokens.memory, kb: tokens.kb };
}

export function antigravityMcpApplicationPrompt(): string {
  return 'Use only the two Agent Cockpit MCP search tools. Call agent-cockpit-memory memory_search exactly once with query '
    + `"${ANTIGRAVITY_APPLICATION_SEARCHES[0].query}" and limit 1. Call agent-cockpit-kb-search search_topics exactly once with query `
    + `"${ANTIGRAVITY_APPLICATION_SEARCHES[1].query}" and limit 1. `
    + 'Extract the AGY_MEMORY code from the returned memory content and the AGY_KB code from the returned topic summary. '
    + 'Reply exactly <memory-code>:<kb-code> with no other text. Do not read files, run commands, write notes, fetch URLs, '
    + 'use other tools or retry a failed or denied action. The answer is in the tool results, not these instructions.';
}

/** Real markdown Memory, SQLite and PGLite; no processor inference or mocked search response. */
export async function prepareAntigravityMcpApplicationFixture(env: ChatRouterEnv, workspace: string, profile: CliProfile) {
  const disabledProcessor: CliProfile = { id: 'synthetic-disabled-memory-processor', name: 'Disabled fixture processor (not native evidence)',
    harness: 'claude-code', authMode: 'account', disabled: true, createdAt: '', updatedAt: '' };
  const settings = await env.chatService.getSettings();
  await env.chatService.saveSettings({ ...settings, systemPrompt: '', cliProfiles: [profile, disabledProcessor],
    defaultBackend: 'antigravity', defaultCliProfileId: profile.id, memory: { cliProfileId: disabledProcessor.id } });
  // The helper's Claude mock is never used as hosted-model or governance evidence.
  env.mockBackend._oneShotImpl = async () => { throw new Error('Unexpected fixture processor invocation'); };
  const conv = await env.chatService.createConversation('Synthetic MCP application fixture', workspace, 'antigravity', undefined, undefined, profile.id);
  assert.equal(conv.backend, 'antigravity'); assert.equal(conv.cliProfileId, profile.id);
  await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
  await env.chatService.setWorkspaceKbEnabled(conv.workspaceId, true);
  await env.chatService.setWorkspaceContextEnabled(conv.workspaceId, false);
  await env.chatService.setWorkspaceRoutinesEnabled(conv.workspaceId, false);
  const memoryCode = `AGY_MEMORY_${crypto.randomBytes(12).toString('hex')}`;
  const kbCode = `AGY_KB_${crypto.randomBytes(12).toString('hex')}`;
  const note = await env.chatService.addMemoryNoteEntry(conv.workspaceId, { source: 'memory-note', filenameHint: 'synthetic-search',
    content: `---\nname: synthetic_lookup\ndescription: cockpit synthetic memory lookup\ntype: project\n---\n\nThe cockpit synthetic memory lookup code is ${memoryCode}.\n` });
  await env.chatService.setWorkspaceKbEmbeddingConfig(conv.workspaceId,
    { dimensions: 3, model: 'fixture-keyword-only', ollamaHost: 'http://127.0.0.1:1' });
  const db = env.chatService.getKbDb(conv.workspaceId);
  assert.ok(db, 'Real SQLite KB is unavailable');
  const title = ANTIGRAVITY_APPLICATION_SEARCHES[1].query, summary = `Synthetic topic code: ${kbCode}`;
  db.upsertTopic({ topicId: 'synthetic-lookup', title, summary, content: summary, updatedAt: new Date().toISOString() });
  const vectors = await env.chatService.getKbVectorStore(conv.workspaceId, 3);
  assert.ok(vectors, 'Real PGLite KB is unavailable');
  await vectors.upsertTopic('synthetic-lookup', title, summary, [1, 0, 0]);
  const memory = await env.chatService.searchWorkspaceMemory(conv.workspaceId, { query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: 1 });
  assert.equal(memory.length, 1); assert.equal(memory[0].filename, note); assert.ok(memory[0].content.includes(memoryCode));
  const topics = await vectors.keywordSearchTopics(title, 1);
  assert.equal(topics.length, 1); assert.equal(topics[0].summary, summary);
  const receipts = { memory: 0, kb: 0 };
  const searchMemory = env.chatService.searchWorkspaceMemory.bind(env.chatService);
  env.chatService.searchWorkspaceMemory = async (workspaceId, options) => {
    assert.equal(workspaceId, conv.workspaceId);
    assert.deepEqual(options, { query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: 1 });
    assert.equal(++receipts.memory, 1, 'Memory search repeated');
    return searchMemory(workspaceId, options);
  };
  const keywordSearch = vectors.keywordSearchTopics.bind(vectors);
  vectors.keywordSearchTopics = async (query, limit) => {
    assert.equal(query, title); assert.equal(limit, 1);
    assert.equal(++receipts.kb, 1, 'KB search repeated');
    return keywordSearch(query, limit);
  };
  const instructions = '# Synthetic MCP application fixture\nOnly call the two requested Agent Cockpit search tools. '
    + 'Return codes from their results only. Never read files or use shell, web, other connectors, notes, agents, login, '
    + 'settings, installation, updates, publishing or scheduling. Never retry failed or denied work.\n';
  await fs.writeFile(path.join(workspace, 'AGENTS.md'), instructions, { mode: 0o600 });
  await env.chatService.setWorkspaceInstructions(conv.workspaceId, instructions);
  return { conv, receipts, expected: `${memoryCode}:${kbCode}` };
}

/** Bounded loopback-only HTTP; bearer tokens never become error text or report fields. */
export async function antigravityApplicationMemoryHttp(baseUrl: string, token: string): Promise<number> {
  const endpoint = new URL('/api/chat/mcp/memory/search', baseUrl);
  assert.equal(endpoint.protocol, 'http:'); assert.equal(endpoint.hostname, '127.0.0.1');
  const body = JSON.stringify({ query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: 1 });
  return new Promise<number>((resolve, reject) => {
    const request = http.request(endpoint, { method: 'POST', headers: {
      'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-memory-token': token,
    } }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode || 0));
      response.on('error', () => reject(new Error('Local Memory response failed')));
    });
    request.setTimeout(10_000, () => request.destroy(new Error('Local Memory request timed out')));
    request.on('error', () => reject(new Error('Local Memory request failed')));
    request.end(body);
  });
}

export interface AntigravityMcpApplicationResults {
  stage: 'preflight' | 'fixture' | 'search' | 'reset' | 'cleanup' | 'complete';
  passed: boolean;
  cleanupVerified: boolean;
  inferenceAttempts: number;
  memorySearches: number;
  kbSearches: number;
  permissionsAllowed: number;
  exactAnswer: boolean;
  memoryTokenRevoked: boolean;
}

export function antigravityMcpApplicationReport(results: AntigravityMcpApplicationResults, helperSha256?: string) {
  if (results.passed) {
    assert.equal(results.stage, 'complete');
    assert.ok(results.cleanupVerified && results.exactAnswer && results.memoryTokenRevoked);
    assert.equal(results.inferenceAttempts, 1);
    assert.equal(results.memorySearches, 1); assert.equal(results.kbSearches, 1); assert.equal(results.permissionsAllowed, 2);
    assert.match(helperSha256 || '', /^[a-f0-9]{64}$/);
  }
  return { schemaVersion: 1, scope: 'in-process-application-memory-kb-search', platform: process.platform, arch: process.arch,
    node: process.version, cliVersion: '1.5.9', executableSha256: ANTIGRAVITY_CHAT_SHA256, helperSha256,
    stage: results.stage, passed: results.passed, cleanupVerified: results.cleanupVerified, inferenceAttempts: results.inferenceAttempts,
    memorySearches: results.memorySearches, kbSearches: results.kbSearches, permissionsAllowed: results.permissionsAllowed,
    exactAnswer: results.exactAnswer, memoryTokenRevoked: results.memoryTokenRevoked,
    realAdapter: true, realMemoryLexicalSearch: results.exactAnswer && results.memorySearches === 1,
    realSqliteSeed: results.exactAnswer, realPgliteKeywordSearch: results.exactAnswer && results.kbSearches === 1,
    sharedTerminalAuth: true, promptRetried: false, processorInferenceCertified: false, writeGovernanceCertified: false,
    kbTokenRevocationCertified: false, ollamaSemanticSearchCertified: false, browserCertified: false,
    escapedChildContainmentCertified: false, accountIsolationCertified: false, completeWorkflowsCertified: false };
}

async function main(): Promise<void> {
  const scope = validateAntigravityMcpApplicationProbe(process.env, process.platform, process.arch, process.version);
  if (scope === 'governed') {
    const { runAntigravityMcpGovernedProbe } = require('./antigravityMcpGovernedProbe') as typeof import('./antigravityMcpGovernedProbe');
    await runAntigravityMcpGovernedProbe();
    return;
  }
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-mcp-app-'));
  await fs.chmod(root, 0o700);
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace, { mode: 0o700 });
  const previousTmp = process.env.TMPDIR, previousPort = process.env.PORT;
  process.env.TMPDIR = root;
  const results: AntigravityMcpApplicationResults = { stage: 'preflight', passed: false, cleanupVerified: false, inferenceAttempts: 0,
    memorySearches: 0, kbSearches: 0, permissionsAllowed: 0, exactAnswer: false, memoryTokenRevoked: false };
  let env: ChatRouterEnv | undefined;
  let adapter: import('../src/services/backends/antigravity').AntigravityAdapter | undefined;
  let helperSha256: string | undefined;
  let executableSha256: string | undefined;
  let fixture: Awaited<ReturnType<typeof prepareAntigravityMcpApplicationFixture>> | undefined;
  try {
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const profile: CliProfile = { id: 'antigravity-native-mcp-fixture', name: 'Synthetic native MCP fixture', harness: 'antigravity',
      authMode: 'account', command: process.env.ANTIGRAVITY_CHAT_COMMAND || process.env.ANTIGRAVITY_PROBE_COMMAND, createdAt: '', updatedAt: '' };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-mcp-probe' });
    executableSha256 = candidate.executable.sha256;
    const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '..')); helperSha256 = helper.sha256;
    profile.command = candidate.command;
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper);
    results.stage = 'fixture';
    const { createChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
    const { AntigravityAdapter } = require('../src/services/backends/antigravity') as typeof import('../src/services/backends/antigravity');
    env = await createChatRouterEnv({ configureDefaultCli: false }); await fs.chmod(env.tmpDir, 0o700);
    process.env.PORT = String((env.server.address() as { port: number }).port);
    adapter = new AntigravityAdapter({ workingDir: workspace }); env.backendRegistry.register(adapter);
    const app = env;
    fixture = await prepareAntigravityMcpApplicationFixture(app, workspace, profile);
    const { conv, receipts, expected } = fixture;
    let tokens: ReturnType<typeof antigravityMcpApplicationTokens> | undefined;
    const nativeSend = adapter.sendMessage.bind(adapter);
    adapter.sendMessage = (message, options) => {
      assert.ok(tokens === undefined, 'Unexpected second native dispatch');
      tokens = antigravityMcpApplicationTokens(options?.mcpServers || [], app.baseUrl);
      return nativeSend(message, options);
    };
    results.stage = 'search';
    app.wsFns.clearBuffer(conv.id);
    const socket = await app.connectWs(conv.id), reading = app.readWsEvents(socket, 180_000);
    const tools = new Map<string, string>(), allowed = new Set<string>(), decisions = new Set<string>();
    const answers: Promise<void>[] = [];
    let decisionFailure: unknown, aborting: Promise<unknown> | undefined;
    const abort = () => aborting ??= app.request('POST', `/api/chat/conversations/${conv.id}/abort`).catch(() => {});
    const fail = (error: unknown) => { decisionFailure ??= error; void abort(); };
    socket.on('message', data => {
      try {
        const frame = JSON.parse(String(data)) as BrowserStreamFrame;
        const decision = antigravityMcpApplicationPermission(frame);
        if (decision) {
          assert.ok([...tools.values()].includes(decision.name), 'Permission lacks its rendered tool start');
          assert.ok(!allowed.has(decision.name) && !decisions.has(decision.decisionId), 'Repeated MCP grant');
          decisions.add(decision.decisionId); allowed.add(decision.name);
          const answer = app.request('POST', `/api/chat/conversations/${conv.id}/input`,
            { text: 'Allow', streamActive: true, decisionId: decision.decisionId })
            .then(response => { assert.equal(response.status, 200); results.permissionsAllowed++; });
          answers.push(answer); void answer.catch(fail);
        } else if (frame.type === 'tool_activity') {
          const search = ANTIGRAVITY_APPLICATION_SEARCHES.find(item => frame.description === `Run ${item.name}`);
          assert.ok(search && frame.tool === 'Tool' && frame.id, 'Unexpected native application tool');
          assert.ok(!tools.has(frame.id) && ![...tools.values()].includes(search.name), 'Repeated native tool');
          tools.set(frame.id, search.name);
        } else if (frame.type === 'tool_outcomes') {
          for (const outcome of frame.outcomes || []) {
            assert.equal(outcome.isError, false, 'MCP action failed'); assert.equal(outcome.status, 'success');
            assert.ok(decisions.has(outcome.toolUseId) || allowed.has(tools.get(outcome.toolUseId) || ''), 'Unapproved MCP outcome');
          }
        }
      } catch (error) { fail(error); }
    });
    try {
      results.inferenceAttempts++;
      assert.equal((await app.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: antigravityMcpApplicationPrompt() })).status, 200);
      const frames = await reading as BrowserStreamFrame[];
      await Promise.all(answers);
      if (decisionFailure) throw decisionFailure;
      assertAntigravityChatTurn(frames);
      assert.equal(tools.size, 2); assert.equal(allowed.size, 2); assert.equal(results.permissionsAllowed, 2);
      assert.deepEqual(receipts, { memory: 1, kb: 1 });
      for (const id of tools.keys()) assert.equal(frames.flatMap(frame => frame.type === 'tool_outcomes' ? frame.outcomes || [] : [])
        .filter(outcome => outcome.toolUseId === id && !outcome.isError && outcome.status === 'success').length, 1);
      const saved = await app.chatService.getConversation(conv.id);
      assert.ok(saved?.externalSessionId, 'Application native session identity was not persisted');
      const finals = saved.messages.filter(message => message.role === 'assistant' && message.turn === 'final');
      assert.equal(finals.length, 1); assert.equal(finals[0].content.trim(), expected); results.exactAnswer = true;
    } catch (error) { await abort(); throw error; }
    finally { socket.close(); await reading; await aborting; }
    const deadline = Date.now() + 10_000;
    while (app.activeStreams.has(conv.id)) { assert.ok(Date.now() < deadline); await delay(20); }
    await app.sessionFinalizers.waitForIdle();
    assert.equal((await app.streamJobs.listActive()).some(job => job.conversationId === conv.id), false);
    assert.ok(tokens, 'No application-issued MCP tokens observed');
    const issued = app.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId);
    assert.ok(issued.token === tokens.memory, 'Observed Memory config did not use the application session');
    results.stage = 'reset';
    // Prevent post-session extraction: this search-only probe must not exercise a fake or hosted processor.
    await app.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, false);
    assert.equal((await app.request('POST', `/api/chat/conversations/${conv.id}/reset`, {})).status, 200);
    await app.sessionFinalizers.waitForIdle();
    await app.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
    assert.equal(await antigravityApplicationMemoryHttp(app.baseUrl, tokens.memory), 401, 'Old application token survived reset');
    results.memoryTokenRevoked = true;
    assert.equal(app.mockBackend._oneShotCalls.length, 0, 'Fixture processor was invoked');
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper);
    results.passed = true;
  } catch { results.passed = false; }
  finally {
    if (fixture) { results.memorySearches = fixture.receipts.memory; results.kbSearches = fixture.receipts.kb; }
    if (results.passed) results.stage = 'cleanup';
    try {
      await cleanupAntigravityChatProbe(async () => { await adapter?.shutdown({ permanent: true }); }, async () => {
        if (env) {
          if (fixture) await env.chatService.setWorkspaceMemoryEnabled(fixture.conv.workspaceId, false);
          await env.chatService.closeKbVectorStores(); env.chatService.closeKbDatabases();
          const { destroyChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
          await destroyChatRouterEnv(env); env = undefined;
        }
        await fs.rm(workspace, { recursive: true, force: true });
      });
      results.cleanupVerified = true; if (results.passed) results.stage = 'complete';
    } catch { results.passed = false; env?.wsShutdown(); env?.server.close(); }
    if (previousTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previousTmp;
    if (previousPort === undefined) delete process.env.PORT; else process.env.PORT = previousPort;
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).stdout.trim();
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify({ ...antigravityMcpApplicationReport(results, helperSha256),
      ...(executableSha256 ? { executableSha256 } : {}),
      revision: /^[a-f0-9]{40}$/.test(revision) ? revision : null }, null, 2), { mode: 0o600 });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} native application MCP search probe. Private sanitized report: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Native draining is unproved; retained scratch must not be removed or reused.\n');
    if (!results.passed) process.exitCode = 1;
  }
}

if (require.main === module) void main().catch(() => { process.stderr.write('Antigravity application MCP probe preflight failed.\n'); process.exitCode = 1; });
