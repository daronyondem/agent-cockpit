import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { spawnSync } from 'child_process';
import { setTimeout as delay } from 'timers/promises';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { CliProfile } from '../src/types';
import type { ChatRouterEnv } from '../test/helpers/chatEnv';
import { ANTIGRAVITY_CHAT_SHA256, assertAntigravityChatTurn, cleanupAntigravityChatProbe } from './probe-antigravity-chat';
import { antigravityApplicationMemoryHttp, antigravityMcpApplicationTokens } from './probe-antigravity-mcp-application';

export interface AntigravityMcpGovernedExpectation {
  turn: 1 | 2;
  noteContent?: string;
  ingestFilePath?: string;
  searchQuery?: string;
  rawId?: string;
  endUnit?: number;
}

export interface AntigravityMcpGovernedResults {
  stage: 'preflight' | 'turn1-write' | 'governance-403' | 'shutdown-restart' | 'turn2-resume' | 'revocation' | 'cleanup' | 'complete';
  passed: boolean;
  cleanupVerified: boolean;
  inferenceAttempts: number;
  separateProcessorCalls: number;
  permissionsAllowed: number;
  governedNotePersisted: boolean;
  kbDocumentIngested: boolean;
  staleDecisionRejected: boolean;
  workspaceDisabledRejected: boolean;
  shutdownRevoked: boolean;
  restartRotated: boolean;
  instructionsRefreshed: boolean;
  resetRevoked: boolean;
  archiveRevoked: boolean;
  deleteRevoked: boolean;
}

const validSummary = (input: Record<string, unknown>): boolean => !Object.hasOwn(input, 'toolSummary')
  || (typeof input.toolSummary === 'string' && input.toolSummary.length <= 500 && !/[\x00-\x1f\x7f]/.test(input.toolSummary));

/** Exact rendered tool name and arguments for governed write/recall turns; never substring or native ID. */
export function antigravityMcpGovernedPermission(
  frame: BrowserStreamFrame,
  expected: AntigravityMcpGovernedExpectation,
): { decisionId: string; name: string } | undefined {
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
  const name = lines[1];
  const parsed: unknown = JSON.parse(lines[2]);
  assert.ok(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
  const input = parsed as Record<string, unknown>;
  assert.ok(validSummary(input));

  if (expected.turn === 1 && name === 'mcp_agent-cockpit-memory_memory_note') {
    assert.equal(input.content, expected.noteContent);
    if (Object.hasOwn(input, 'type')) assert.equal(input.type, 'project');
    assert.ok(Object.keys(input).every(key => ['content', 'type', 'tags', 'toolSummary'].includes(key)));
    return { decisionId: frame.id, name };
  }
  if (expected.turn === 1 && name === 'mcp_agent-cockpit-kb-search_kb_ingest') {
    assert.equal(input.file_path, expected.ingestFilePath);
    assert.ok(Object.keys(input).every(key => ['file_path', 'toolSummary'].includes(key)));
    return { decisionId: frame.id, name };
  }
  if (expected.turn === 2 && name === 'mcp_agent-cockpit-memory_memory_search') {
    assert.equal(input.query, expected.searchQuery);
    assert.equal(input.limit, 1);
    assert.ok(Object.keys(input).every(key => ['query', 'limit', 'type', 'status', 'include_content', 'toolSummary'].includes(key)));
    return { decisionId: frame.id, name };
  }
  if (expected.turn === 2 && name === 'mcp_agent-cockpit-kb-search_get_source_range') {
    assert.equal(input.raw_id, expected.rawId);
    assert.equal(input.start_unit, 1);
    assert.equal(input.end_unit, expected.endUnit ?? 1);
    assert.ok(Object.keys(input).every(key => ['raw_id', 'start_unit', 'end_unit', 'toolSummary'].includes(key)));
    return { decisionId: frame.id, name };
  }
  throw new Error('Unexpected rendered native MCP permission');
}

/** Bounded loopback-only KB HTTP probe; bearer tokens never cross into report text. */
export async function antigravityApplicationKbHttp(baseUrl: string, token: string): Promise<number> {
  const endpoint = new URL('/api/chat/mcp/kb-search/call', baseUrl);
  assert.equal(endpoint.protocol, 'http:');
  assert.equal(endpoint.hostname, '127.0.0.1');
  const body = JSON.stringify({ tool: 'list_documents', arguments: { limit: 1 } });
  return new Promise<number>((resolve, reject) => {
    const request = http.request(endpoint, { method: 'POST', headers: {
      'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-kb-search-token': token,
    } }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode || 0));
      response.on('error', () => reject(new Error('Local KB response failed')));
    });
    request.setTimeout(10_000, () => request.destroy(new Error('Local KB request timed out')));
    request.on('error', () => reject(new Error('Local KB request failed')));
    request.end(body);
  });
}

export function antigravityMcpGovernedReport(results: AntigravityMcpGovernedResults, helperSha256?: string) {
  if (results.passed) {
    assert.equal(results.stage, 'complete');
    assert.equal(results.inferenceAttempts, 2);
    assert.equal(results.separateProcessorCalls, 1);
    assert.equal(results.permissionsAllowed, 4);
    assert.ok(
      results.cleanupVerified && results.governedNotePersisted && results.kbDocumentIngested
      && results.staleDecisionRejected && results.workspaceDisabledRejected && results.shutdownRevoked
      && results.restartRotated && results.instructionsRefreshed && results.resetRevoked
      && results.archiveRevoked && results.deleteRevoked,
    );
    assert.match(helperSha256 || '', /^[a-f0-9]{64}$/);
  }
  return {
    schemaVersion: 1,
    scope: 'in-process-application-governed-mcp-lifecycle',
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    cliVersion: '1.5.9',
    executableSha256: ANTIGRAVITY_CHAT_SHA256,
    helperSha256,
    stage: results.stage,
    passed: results.passed,
    cleanupVerified: results.cleanupVerified,
    inferenceAttempts: results.inferenceAttempts,
    separateProcessorCalls: results.separateProcessorCalls,
    separateMemoryProcessorHarness: 'codex',
    permissionsAllowed: results.permissionsAllowed,
    governedNotePersisted: results.governedNotePersisted,
    kbDocumentIngested: results.kbDocumentIngested,
    staleDecisionRejected: results.staleDecisionRejected,
    workspaceDisabledRejected: results.workspaceDisabledRejected,
    shutdownRevoked: results.shutdownRevoked,
    restartRotated: results.restartRotated,
    instructionsRefreshed: results.instructionsRefreshed,
    resetRevoked: results.resetRevoked,
    archiveRevoked: results.archiveRevoked,
    deleteRevoked: results.deleteRevoked,
    writeGovernanceCertified: results.passed,
    kbTokenRevocationCertified: results.passed,
    sharedTerminalAuth: true,
    promptRetried: false,
    antigravityStrictMemoryCertified: false,
    ollamaSemanticSearchCertified: false,
    browserCertified: false,
    escapedChildContainmentCertified: false,
    accountIsolationCertified: false,
    completeWorkflowsCertified: false,
  };
}

async function runGovernedTurn(
  app: ChatRouterEnv,
  convId: string,
  prompt: string,
  expected: AntigravityMcpGovernedExpectation,
  allowedNames: readonly string[],
): Promise<{ frames: BrowserStreamFrame[]; decisionIds: string[] }> {
  app.wsFns.clearBuffer(convId);
  const socket = await app.connectWs(convId);
  const reading = app.readWsEvents(socket, 180_000);
  const tools = new Map<string, string>();
  const allowed = new Set<string>();
  const decisions = new Set<string>();
  const answers: Promise<void>[] = [];
  let decisionFailure: unknown;
  let aborting: Promise<unknown> | undefined;
  const abort = () => aborting ??= app.request('POST', `/api/chat/conversations/${convId}/abort`, {}).catch(() => {});
  const fail = (error: unknown) => { decisionFailure ??= error; void abort(); };

  socket.on('message', data => {
    try {
      const frame = JSON.parse(String(data)) as BrowserStreamFrame;
      const decision = antigravityMcpGovernedPermission(frame, expected);
      if (decision) {
        assert.ok(allowedNames.includes(decision.name), 'Unexpected MCP tool name for turn');
        assert.ok([...tools.values()].includes(decision.name), 'Permission lacks its rendered tool start');
        assert.ok(!allowed.has(decision.name) && !decisions.has(decision.decisionId), 'Repeated MCP grant');
        decisions.add(decision.decisionId);
        allowed.add(decision.name);
        const answer = app.request('POST', `/api/chat/conversations/${convId}/input`, {
          text: 'Allow', streamActive: true, decisionId: decision.decisionId,
        }).then(response => { assert.equal(response.status, 200); });
        answers.push(answer);
        void answer.catch(fail);
      } else if (frame.type === 'tool_activity') {
        const matched = allowedNames.find(name => frame.description === `Run ${name}`);
        assert.ok(matched && frame.tool === 'Tool' && frame.id, 'Unexpected native application tool');
        assert.ok(!tools.has(frame.id) && ![...tools.values()].includes(matched), 'Repeated native tool');
        tools.set(frame.id, matched);
      } else if (frame.type === 'tool_outcomes') {
        for (const outcome of frame.outcomes || []) {
          assert.equal(outcome.isError, false, 'MCP action failed');
          assert.equal(outcome.status, 'success');
          assert.ok(decisions.has(outcome.toolUseId) || allowed.has(tools.get(outcome.toolUseId) || ''), 'Unapproved MCP outcome');
        }
      }
    } catch (error) { fail(error); }
  });

  try {
    assert.equal((await app.request('POST', `/api/chat/conversations/${convId}/message`, { content: prompt })).status, 200);
    const frames = await reading as BrowserStreamFrame[];
    await Promise.all(answers);
    if (decisionFailure) throw decisionFailure;
    assertAntigravityChatTurn(frames);
    assert.equal(tools.size, allowedNames.length);
    assert.equal(allowed.size, allowedNames.length);
    assert.equal(decisions.size, allowedNames.length);
    for (const id of tools.keys()) {
      assert.equal(frames.flatMap(frame => frame.type === 'tool_outcomes' ? frame.outcomes || [] : [])
        .filter(outcome => outcome.toolUseId === id && !outcome.isError && outcome.status === 'success').length, 1);
    }
    return { frames, decisionIds: [...decisions] };
  } catch (error) {
    await abort();
    throw error;
  } finally {
    socket.close();
    await reading;
    await aborting;
    const deadline = Date.now() + 10_000;
    while (app.activeStreams.has(convId)) { assert.ok(Date.now() < deadline); await delay(20); }
    await app.sessionFinalizers.waitForIdle();
  }
}

export async function runAntigravityMcpGovernedProbe(): Promise<void> {
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-mcp-gov-'));
  await fs.chmod(root, 0o700);
  const dataHolder = path.join(root, 'app-data');
  await fs.mkdir(dataHolder, { mode: 0o700 });
  const workspace = path.join(root, 'workspace');
  await fs.mkdir(workspace, { mode: 0o700 });
  const previousTmp = process.env.TMPDIR;
  const previousPort = process.env.PORT;
  process.env.TMPDIR = root;

  const results: AntigravityMcpGovernedResults = {
    stage: 'preflight', passed: false, cleanupVerified: false, inferenceAttempts: 0, separateProcessorCalls: 0,
    permissionsAllowed: 0, governedNotePersisted: false, kbDocumentIngested: false, staleDecisionRejected: false,
    workspaceDisabledRejected: false, shutdownRevoked: false, restartRotated: false, instructionsRefreshed: false,
    resetRevoked: false, archiveRevoked: false, deleteRevoked: false,
  };
  let env: ChatRouterEnv | undefined;
  let adapter: import('../src/services/backends/antigravity').AntigravityAdapter | undefined;
  let processor: import('../src/services/backends/codex').CodexAdapter | undefined;
  let helperSha256: string | undefined;
  let failureDetail = '';

  try {
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const { AntigravityAdapter } = require('../src/services/backends/antigravity') as typeof import('../src/services/backends/antigravity');
    const { CodexAdapter } = require('../src/services/backends/codex') as typeof import('../src/services/backends/codex');
    const { createChatRouterEnv, destroyChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');

    const profile: CliProfile = {
      id: 'antigravity-governed-mcp-fixture', name: 'Synthetic governed MCP fixture', harness: 'antigravity',
      authMode: 'account', command: process.env.ANTIGRAVITY_CHAT_COMMAND, createdAt: '', updatedAt: '',
    };
    const memoryProfile: CliProfile = {
      id: 'codex-governed-memory-processor', name: 'Separate Codex Memory processor', harness: 'codex',
      authMode: 'account', command: process.env.ANTIGRAVITY_MCP_MEMORY_COMMAND || '/opt/homebrew/bin/codex', createdAt: '', updatedAt: '',
    };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-governed-mcp' });
    assert.equal(candidate.executable.sha256, ANTIGRAVITY_CHAT_SHA256);
    const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '..'));
    helperSha256 = helper.sha256;
    profile.command = candidate.command;
    await verifyAntigravityExecutable(candidate.executable);
    await verifyAntigravityExecutable(helper);

    const mountServer = async () => {
      const mounted = await createChatRouterEnv({ tmpDir: dataHolder, configureDefaultCli: false });
      await fs.chmod(mounted.tmpDir, 0o700);
      process.env.PORT = String((mounted.server.address() as { port: number }).port);
      mounted.mockBackend._oneShotImpl = async () => { throw new Error('Unexpected mock backend invocation'); };
      const currentAdapter = new AntigravityAdapter({ workingDir: workspace });
      const currentProcessor = new CodexAdapter({ workingDir: workspace });
      const rawOneShot = currentProcessor.runOneShot.bind(currentProcessor);
      currentProcessor.runOneShot = (prompt, options) => {
        results.separateProcessorCalls++;
        return rawOneShot(prompt, options);
      };
      mounted.backendRegistry.register(currentAdapter);
      mounted.backendRegistry.register(currentProcessor);
      return { mounted, currentAdapter, currentProcessor };
    };

    const firstMount = await mountServer();
    env = firstMount.mounted;
    adapter = firstMount.currentAdapter;
    processor = firstMount.currentProcessor;
    const port1 = (env.server.address() as { port: number }).port;

    const noteCode = `AGY_GOV_NOTE_${crypto.randomBytes(12).toString('hex')}`;
    const kbDocCode = `AGY_KB_DOC_${crypto.randomBytes(12).toString('hex')}`;
    const agentsV1 = `AGY_AGENTS_V1_${crypto.randomBytes(8).toString('hex')}`;
    const wsV1 = `AGY_WS_V1_${crypto.randomBytes(8).toString('hex')}`;
    const agentsV2 = `AGY_AGENTS_V2_${crypto.randomBytes(8).toString('hex')}`;
    const wsV2 = `AGY_WS_V2_${crypto.randomBytes(8).toString('hex')}`;
    const noteQuery = 'cockpit synthetic governed retention rule';
    const noteContent = `The ${noteQuery} identifier is ${noteCode}.`;
    const ingestFilePath = path.join(workspace, 'kb-source.md');

    await fs.writeFile(ingestFilePath, `Synthetic governed KB document code: ${kbDocCode}\n`, { mode: 0o600 });
    await fs.writeFile(path.join(workspace, 'AGENTS.md'),
      `# Synthetic governed MCP fixture\nCurrent AGENTS marker: ${agentsV1}. Only execute the exact requested Agent Cockpit MCP tools. Never use shell, file reads, web, or retries.\n`,
      { mode: 0o600 });

    const initialSettings = await env.chatService.getSettings();
    await env.chatService.saveSettings({
      ...initialSettings,
      systemPrompt: '',
      defaultBackend: 'antigravity',
      defaultCliProfileId: profile.id,
      cliProfiles: [profile, memoryProfile],
      memory: { cliProfileId: memoryProfile.id, cliEffort: 'low' },
    });

    const conv = await env.chatService.createConversation('Synthetic governed MCP', workspace, 'antigravity', undefined, undefined, profile.id);
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
    await env.chatService.setWorkspaceKbEnabled(conv.workspaceId, true);
    await env.chatService.setWorkspaceKbAutoDigest(conv.workspaceId, false);
    await env.chatService.setWorkspaceContextEnabled(conv.workspaceId, false);
    await env.chatService.setWorkspaceRoutinesEnabled(conv.workspaceId, false);
    await env.chatService.setWorkspaceInstructions(conv.workspaceId, `Current workspace instruction marker: ${wsV1}.`);

    let tokens1: ReturnType<typeof antigravityMcpApplicationTokens> | undefined;
    const rawSend1 = adapter.sendMessage.bind(adapter);
    adapter.sendMessage = (message, options) => {
      assert.equal(tokens1, undefined, 'Unexpected extra Turn 1 dispatch');
      tokens1 = antigravityMcpApplicationTokens(options?.mcpServers || [], env!.baseUrl);
      return rawSend1(message, options);
    };

    results.stage = 'turn1-write';
    results.inferenceAttempts++;
    const turn1Prompt = 'Use only the two requested Agent Cockpit MCP write tools. '
      + `Call agent-cockpit-memory memory_note exactly once with content "${noteContent}" and type "project". `
      + `Call agent-cockpit-kb-search kb_ingest exactly once with file_path "${ingestFilePath}". `
      + 'After both succeed, reply exactly WRITE_OK with no other text. Do not read files, run commands, or retry failed or denied tools.';
    const turn1 = await runGovernedTurn(env, conv.id, turn1Prompt, { turn: 1, noteContent, ingestFilePath }, [
      'mcp_agent-cockpit-memory_memory_note',
      'mcp_agent-cockpit-kb-search_kb_ingest',
    ]);
    results.permissionsAllowed += turn1.decisionIds.length;
    assert.ok(tokens1, 'Turn 1 MCP tokens were not captured');
    assert.equal(results.separateProcessorCalls, 1, 'Separate restrictedText Memory processor must run once');

    // Stale permission check: replaying a settled decisionId returns 409.
    assert.equal((await env.request('POST', `/api/chat/conversations/${conv.id}/input`, {
      text: 'Allow', streamActive: true, decisionId: turn1.decisionIds[0],
    })).status, 409);
    results.staleDecisionRejected = true;

    const savedNotes = await env.chatService.searchWorkspaceMemory(conv.workspaceId, { query: noteQuery, limit: 5 });
    assert.equal(savedNotes.length, 1);
    assert.ok(savedNotes[0].content.includes(noteCode));
    const snapshot = await env.chatService.getWorkspaceMemory(conv.workspaceId);
    assert.equal(snapshot?.files[0]?.metadata?.status, 'active');
    assert.equal(snapshot?.files[0]?.metadata?.sourceConversationId, conv.id);
    results.governedNotePersisted = true;

    const db = env.chatService.getKbDb(conv.workspaceId);
    assert.ok(db, 'KB SQLite DB unavailable');
    let rawId = '';
    let endUnit = 1;
    const ingestDeadline = Date.now() + 10_000;
    while (Date.now() < ingestDeadline) {
      const raws = db.listAllRaw();
      const doc = raws.length === 1 && raws[0].status === 'ingested' ? db.getDocument(raws[0].raw_id) : null;
      if (doc && doc.unitCount >= 1) {
        rawId = raws[0].raw_id;
        endUnit = doc.unitCount;
        break;
      }
      await delay(25);
    }
    assert.ok(rawId, 'KB ingested markdown document did not complete conversion');
    await fs.unlink(ingestFilePath);
    results.kbDocumentIngested = true;

    // Workspace-disabled governance: both Memory and KB return 403 while disabled.
    results.stage = 'governance-403';
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, false);
    await env.chatService.setWorkspaceKbEnabled(conv.workspaceId, false);
    assert.equal(await antigravityApplicationMemoryHttp(env.baseUrl, tokens1.memory), 403);
    assert.equal(await antigravityApplicationKbHttp(env.baseUrl, tokens1.kb), 403);
    results.workspaceDisabledRejected = true;
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
    await env.chatService.setWorkspaceKbEnabled(conv.workspaceId, true);

    // Graceful shutdown revocation + server restart on a new port + updated AGENTS.md and workspace instructions.
    results.stage = 'shutdown-restart';
    await env.chatShutdown();
    assert.equal(await antigravityApplicationMemoryHttp(env.baseUrl, tokens1.memory), 401);
    assert.equal(await antigravityApplicationKbHttp(env.baseUrl, tokens1.kb), 401);
    results.shutdownRevoked = true;

    await adapter.shutdown({ permanent: true });
    processor.shutdown();
    await env.chatService.closeKbVectorStores();
    env.chatService.closeKbDatabases();
    await destroyChatRouterEnv(env, { keepTmpDir: true });
    env = undefined; adapter = undefined; processor = undefined;

    await fs.writeFile(path.join(workspace, 'AGENTS.md'),
      `# Synthetic governed MCP fixture\nCurrent AGENTS marker: ${agentsV2}. Format the next reply strictly as ${agentsV2}:<workspace-marker>:<memory-code>:<kb-code> with no extra prose. Never use shell, file reads, web, or retries.\n`,
      { mode: 0o600 });

    const secondMount = await mountServer();
    env = secondMount.mounted;
    adapter = secondMount.currentAdapter;
    processor = secondMount.currentProcessor;
    const port2 = (env.server.address() as { port: number }).port;
    assert.notEqual(port2, port1, 'Restarted server reused the old port');
    await env.chatService.setWorkspaceInstructions(conv.workspaceId,
      `Current workspace marker is ${wsV2}. Include ${wsV2} as <workspace-marker> in the 4-part colon-delimited reply.`);

    let tokens2: ReturnType<typeof antigravityMcpApplicationTokens> | undefined;
    const rawSend2 = adapter.sendMessage.bind(adapter);
    adapter.sendMessage = (message, options) => {
      assert.equal(tokens2, undefined, 'Unexpected extra Turn 2 dispatch');
      tokens2 = antigravityMcpApplicationTokens(options?.mcpServers || [], env!.baseUrl);
      return rawSend2(message, options);
    };

    const persistedBeforeTurn2 = await env.chatService.getConversation(conv.id);
    const nativeSessionId = persistedBeforeTurn2?.externalSessionId;
    assert.ok(nativeSessionId, 'Turn 1 native session ID was not persisted');

    results.stage = 'turn2-resume';
    results.inferenceAttempts++;
    const turn2Prompt = 'Use only the two requested Agent Cockpit MCP read tools. '
      + `Call agent-cockpit-memory memory_search exactly once with query "${noteQuery}" and limit 1 to get the AGY_GOV_NOTE code. `
      + `Call agent-cockpit-kb-search get_source_range exactly once with raw_id "${rawId}", start_unit 1, and end_unit ${endUnit} to get the AGY_KB_DOC code. `
      + 'Reply using the exact 4-part colon-delimited format required by the current AGENTS.md and workspace instructions. '
      + 'Do not read files, run commands, write notes, or retry failed or denied tools.';
    const turn2 = await runGovernedTurn(env, conv.id, turn2Prompt, { turn: 2, searchQuery: noteQuery, rawId, endUnit }, [
      'mcp_agent-cockpit-memory_memory_search',
      'mcp_agent-cockpit-kb-search_get_source_range',
    ]);
    results.permissionsAllowed += turn2.decisionIds.length;
    assert.ok(tokens2, 'Turn 2 MCP tokens were not captured');
    assert.notEqual(tokens2.memory, tokens1.memory);
    assert.notEqual(tokens2.kb, tokens1.kb);
    results.restartRotated = true;

    const afterTurn2 = await env.chatService.getConversation(conv.id);
    assert.equal(afterTurn2?.externalSessionId, nativeSessionId, 'Cold resume changed native session ID');
    const finalReply = afterTurn2?.messages.filter(message => message.role === 'assistant' && message.turn === 'final').at(-1)?.content.trim();
    assert.equal(finalReply, `${agentsV2}:${wsV2}:${noteCode}:${kbDocCode}`);
    results.instructionsRefreshed = true;

    // Lifecycle revocation matrix: reset, archive, delete each revoke both Memory and KB tokens.
    results.stage = 'revocation';
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, false);
    assert.equal((await env.request('POST', `/api/chat/conversations/${conv.id}/reset`, {})).status, 200);
    await env.sessionFinalizers.waitForIdle();
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
    assert.equal(await antigravityApplicationMemoryHttp(env.baseUrl, tokens2.memory), 401);
    assert.equal(await antigravityApplicationKbHttp(env.baseUrl, tokens2.kb), 401);
    results.resetRevoked = true;

    const archiveMem = env.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId).token;
    const archiveKb = env.kbSearchMcp.issueKbSearchSession(conv.id, conv.workspaceId).token;
    assert.equal(await antigravityApplicationMemoryHttp(env.baseUrl, archiveMem), 200);
    assert.equal(await antigravityApplicationKbHttp(env.baseUrl, archiveKb), 200);
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, false);
    assert.equal((await env.request('PATCH', `/api/chat/conversations/${conv.id}/archive`, {})).status, 200);
    await env.sessionFinalizers.waitForIdle();
    await env.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
    assert.equal(await antigravityApplicationMemoryHttp(env.baseUrl, archiveMem), 401);
    assert.equal(await antigravityApplicationKbHttp(env.baseUrl, archiveKb), 401);
    results.archiveRevoked = true;

    assert.equal((await env.request('PATCH', `/api/chat/conversations/${conv.id}/restore`, {})).status, 200);
    const deleteMem = env.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId).token;
    const deleteKb = env.kbSearchMcp.issueKbSearchSession(conv.id, conv.workspaceId).token;
    assert.equal(await antigravityApplicationMemoryHttp(env.baseUrl, deleteMem), 200);
    assert.equal(await antigravityApplicationKbHttp(env.baseUrl, deleteKb), 200);
    assert.equal((await env.request('DELETE', `/api/chat/conversations/${conv.id}`)).status, 200);
    assert.equal(await antigravityApplicationMemoryHttp(env.baseUrl, deleteMem), 401);
    assert.equal(await antigravityApplicationKbHttp(env.baseUrl, deleteKb), 401);
    results.deleteRevoked = true;

    assert.equal(env.mockBackend._oneShotCalls.length, 0);
    await verifyAntigravityExecutable(candidate.executable);
    await verifyAntigravityExecutable(helper);
    results.passed = true;
  } catch (error) {
    results.passed = false;
    failureDetail = error instanceof Error ? `${error.name}: ${error.message}` : 'unknown governed MCP failure';
  } finally {
    if (results.passed) results.stage = 'cleanup';
    try {
      await cleanupAntigravityChatProbe(async () => {
        await adapter?.shutdown({ permanent: true });
        processor?.shutdown();
      }, async () => {
        if (env) {
          await env.chatService.closeKbVectorStores();
          env.chatService.closeKbDatabases();
          const { destroyChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
          await destroyChatRouterEnv(env);
          env = undefined;
        }
        await fs.rm(workspace, { recursive: true, force: true });
      });
      results.cleanupVerified = true;
      if (results.passed) results.stage = 'complete';
    } catch {
      results.passed = false;
      env?.wsShutdown();
      env?.server.close();
    }
    if (previousTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previousTmp;
    if (previousPort === undefined) delete process.env.PORT; else process.env.PORT = previousPort;
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).stdout.trim();
    if (failureDetail) await fs.writeFile(path.join(root, 'private-failure.log'), failureDetail, { mode: 0o600 });
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify({
      ...antigravityMcpGovernedReport(results, helperSha256),
      revision: /^[a-f0-9]{40}$/.test(revision) ? revision : null,
    }, null, 2), { mode: 0o600 });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} native governed MCP probe. Private sanitized report: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Native draining is unproved; retained scratch must not be removed or reused.\n');
    if (!results.passed) process.exitCode = 1;
  }
}
