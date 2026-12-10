import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  ANTIGRAVITY_APPLICATION_SEARCHES, antigravityApplicationMemoryHttp, antigravityMcpApplicationPermission,
  antigravityMcpApplicationPrompt, antigravityMcpApplicationReport, antigravityMcpApplicationTokens,
  prepareAntigravityMcpApplicationFixture, validateAntigravityMcpApplicationProbe, type AntigravityMcpApplicationResults,
} from '../scripts/probe-antigravity-mcp-application';
import {
  antigravityApplicationKbHttp, antigravityMcpGovernedPermission, antigravityMcpGovernedReport,
  type AntigravityMcpGovernedResults,
} from '../scripts/antigravityMcpGovernedProbe';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { CliProfile, McpServerConfig } from '../src/types';
import { createChatRouterEnv, destroyChatRouterEnv } from './helpers/chatEnv';
import { createKbSearchMcpServer } from '../src/services/kbSearchMcp';
import { AntigravityAdapter } from '../src/services/backends/antigravity';

const baseUrl = 'http://127.0.0.1:12345';
const profile: CliProfile = { id: 'synthetic-native-fixture', name: 'Synthetic fixture', harness: 'antigravity',
  authMode: 'account', createdAt: '', updatedAt: '' };
const permission = (index = 0, args: unknown = { query: ANTIGRAVITY_APPLICATION_SEARCHES[index].query, limit: 1 }): BrowserStreamFrame => ({
  type: 'tool_activity', tool: 'AskUserQuestion', id: 'opaque-rendered-decision', decisionBound: true, isQuestion: true,
  questions: [{ question: `Allow this MCP tool once?\n${ANTIGRAVITY_APPLICATION_SEARCHES[index].name}\n${JSON.stringify(args)}`,
    options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: false }],
});
function servers(): McpServerConfig[] {
  return [{ name: 'agent-cockpit-memory', command: 'node', args: [path.resolve(__dirname, '../src/services/memoryMcp/stub.cjs')], env: [
    { name: 'MEMORY_TOKEN', value: 'a'.repeat(48) }, { name: 'MEMORY_ENDPOINT', value: `${baseUrl}/api/chat/mcp/memory/notes` },
    { name: 'MEMORY_SEARCH_ENDPOINT', value: `${baseUrl}/api/chat/mcp/memory/search` },
  ] }, { name: 'agent-cockpit-kb-search', command: 'node', args: [path.resolve(__dirname, '../src/services/kbSearchMcp/stub.cjs')], env: [
    { name: 'KB_SEARCH_TOKEN', value: 'b'.repeat(48) }, { name: 'KB_SEARCH_ENDPOINT', value: `${baseUrl}/api/chat/mcp/kb-search/call` },
  ] }];
}
const results = (): AntigravityMcpApplicationResults => ({ stage: 'complete', passed: true, cleanupVerified: true,
  inferenceAttempts: 1, memorySearches: 1, kbSearches: 1, permissionsAllowed: 2, exactAnswer: true, memoryTokenRevoked: true });

describe('native Antigravity application MCP probe policy', () => {
  test('requires deliberate opt-in, native macOS arm64 and compatible SQLite runtime', () => {
    const env = { ANTIGRAVITY_MCP_APPLICATION_PROBE: '1' };
    expect(() => validateAntigravityMcpApplicationProbe(env, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();
    expect(() => validateAntigravityMcpApplicationProbe({}, 'darwin', 'arm64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityMcpApplicationProbe(env, 'linux', 'arm64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityMcpApplicationProbe(env, 'darwin', 'x64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityMcpApplicationProbe(env, 'darwin', 'arm64', 'v22.22.3')).toThrow();
    expect(() => validateAntigravityMcpApplicationProbe({ ...env, AUTO_UPDATER_TEST_MODE: '1' }, 'darwin', 'arm64', 'v26.0.0')).toThrow();
  });

  test.each([0, 1])('grants only an exact rendered search name/query/limit and returns its opaque ID: %i', index => {
    expect(antigravityMcpApplicationPermission(permission(index))).toEqual({ decisionId: 'opaque-rendered-decision', name: ANTIGRAVITY_APPLICATION_SEARCHES[index].name });
    expect(antigravityMcpApplicationPermission(permission(index, { limit: 1, query: ANTIGRAVITY_APPLICATION_SEARCHES[index].query,
      toolSummary: 'Search the synthetic fixture' }))).toEqual({ decisionId: 'opaque-rendered-decision', name: ANTIGRAVITY_APPLICATION_SEARCHES[index].name });
  });

  test('ignores ordinary frames and fails unknown names without substring-based grants', () => {
    expect(antigravityMcpApplicationPermission({ type: 'text', content: 'Allow' })).toBeUndefined();
    const frame = permission();
    if (frame.type !== 'tool_activity') throw new Error('Wrong fixture');
    expect(() => antigravityMcpApplicationPermission({ ...frame, questions: [{ ...frame.questions![0],
      question: frame.questions![0].question.replace('mcp_agent-cockpit-memory_memory_search', 'mcp_untrusted_memory_search') }] })).toThrow();
    expect(() => antigravityMcpApplicationPermission({ ...frame, questions: [{ ...frame.questions![0],
      question: frame.questions![0].question.replace('memory_search', 'memory_note') }] })).toThrow();
  });

  test.each([
    { query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: 2 },
    { query: 'a private query', limit: 1 }, { query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: '1' },
    { query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: 1, include_content: false },
    { query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: 1, toolSummary: 'x'.repeat(501) },
    { query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: 1, toolSummary: 'line\nbreak' },
    { query: ANTIGRAVITY_APPLICATION_SEARCHES[0].query, limit: 1, toolSummary: null }, [], null,
  ])('rejects changed arguments rather than broadening the granted tool: %p', args => {
    expect(() => antigravityMcpApplicationPermission(permission(0, args))).toThrow();
  });

  test.each([{ id: undefined }, { decisionBound: false }, { tool: 'Tool' },
    { questions: [] }, { questions: [{ question: 'Allow?', options: [{ label: 'Allow always' }, { label: 'Deny' }], allowFreeform: false }] },
  ])('rejects missing opaque authority or unverified card schemas: %p', change => {
    expect(() => antigravityMcpApplicationPermission({ ...permission(), ...change })).toThrow();
  });

  test('captures only legitimate application-issued session config in memory', () => {
    expect(antigravityMcpApplicationTokens(servers(), baseUrl)).toEqual({ memory: 'a'.repeat(48), kb: 'b'.repeat(48) });
    expect(() => antigravityMcpApplicationTokens(servers().slice(0, 1), baseUrl)).toThrow();
    expect(() => antigravityMcpApplicationTokens([servers()[0], servers()[0]], baseUrl)).toThrow();
    const altered = servers(); altered[0].env![2].value = 'https://external.invalid/search';
    expect(() => antigravityMcpApplicationTokens(altered, baseUrl)).toThrow();
    const extra = servers(); extra[1].env!.push({ name: 'SECRET', value: 'private value' });
    expect(() => antigravityMcpApplicationTokens(extra, baseUrl)).toThrow();
    const command = servers(); command[0].command = '/untrusted/node';
    expect(() => antigravityMcpApplicationTokens(command, baseUrl)).toThrow();
    const shim = servers(); shim[0].args = ['/untrusted/stub.cjs'];
    expect(() => antigravityMcpApplicationTokens(shim, baseUrl)).toThrow();
    const token = servers(); token[0].env![0].value = 'private-token';
    expect(() => antigravityMcpApplicationTokens(token, baseUrl)).toThrow();
  });

  test('the one native prompt contains lookup terms but never the generated answer', () => {
    const prompt = antigravityMcpApplicationPrompt();
    for (const search of ANTIGRAVITY_APPLICATION_SEARCHES) expect(prompt).toContain(search.query);
    expect(prompt).not.toMatch(/AGY_(MEMORY|KB)_[a-f0-9]{24}/);
    expect(prompt).toContain('Do not read files'); expect(prompt).toContain('retry a failed or denied action');
  });

  test('report is an allowlisted projection and keeps all broader claims false', () => {
    const report = antigravityMcpApplicationReport(Object.assign(results(), { token: 'private-token', account: 'private-account',
      frames: [{ content: 'private-model-prose' }], expected: 'private-nonce' }), 'c'.repeat(64));
    expect(JSON.stringify(report)).not.toMatch(/private-token|private-account|private-model-prose|private-nonce/);
    expect(report).toMatchObject({ passed: true, inferenceAttempts: 1, memorySearches: 1, kbSearches: 1, permissionsAllowed: 2,
      memoryTokenRevoked: true, promptRetried: false, processorInferenceCertified: false, writeGovernanceCertified: false,
      kbTokenRevocationCertified: false, ollamaSemanticSearchCertified: false, browserCertified: false,
      escapedChildContainmentCertified: false, accountIsolationCertified: false, completeWorkflowsCertified: false });
  });

  test.each([{ stage: 'search' as const }, { cleanupVerified: false }, { inferenceAttempts: 2 }, { memorySearches: 0 },
    { kbSearches: 2 }, { permissionsAllowed: 1 }, { exactAnswer: false }, { memoryTokenRevoked: false },
  ])('incomplete or retried work cannot report success: %p', change => {
    expect(() => antigravityMcpApplicationReport({ ...results(), ...change }, 'c'.repeat(64))).toThrow();
  });

  test('failed preflight reports no native success and rejects non-loopback revocation URLs', async () => {
    expect(antigravityMcpApplicationReport({ ...results(), passed: false, stage: 'preflight', inferenceAttempts: 0,
      memorySearches: 0, kbSearches: 0, permissionsAllowed: 0, exactAnswer: false, memoryTokenRevoked: false }))
      .toMatchObject({ passed: false, realMemoryLexicalSearch: false, realSqliteSeed: false, realPgliteKeywordSearch: false });
    expect(() => antigravityMcpApplicationReport(results())).toThrow();
    await expect(antigravityApplicationMemoryHttp('https://127.0.0.1:12345', 'private-token')).rejects.toThrow();
    await expect(antigravityApplicationMemoryHttp('http://external.invalid', 'private-token')).rejects.toThrow();
  });
});

describe('application MCP fixture without native inference', () => {
  test('real markdown Memory and SQLite/PGLite search; actual reset rejects the previously valid Memory token', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-mcp-fixture-'));
    const previousPort = process.env.PORT;
    const env = await createChatRouterEnv({ configureDefaultCli: false });
    const adapter = new AntigravityAdapter({ workingDir: workspace });
    env.backendRegistry.register(adapter);
    process.env.PORT = String((env.server.address() as { port: number }).port);
    let convId: string | undefined;
    try {
      const fixture = await prepareAntigravityMcpApplicationFixture(env, workspace, profile);
      convId = fixture.conv.id;
      expect(fixture.receipts).toEqual({ memory: 0, kb: 0 });
      expect(fixture.expected).toMatch(/^AGY_MEMORY_[a-f0-9]{24}:AGY_KB_[a-f0-9]{24}$/);
      const settings = await env.chatService.getSettings();
      expect(settings.defaultCliProfileId).toBe(profile.id);
      expect(settings.cliProfiles?.find(item => item.id === settings.memory?.cliProfileId)?.disabled).toBe(true);
      const memory = env.memoryMcp.issueMemoryMcpSession(convId, fixture.conv.workspaceId);
      expect(memory.mcpServers[0].name).toBe('agent-cockpit-memory');
      expect(await antigravityApplicationMemoryHttp(env.baseUrl, memory.token)).toBe(200);
      expect(fixture.receipts.memory).toBe(1);
      // This second real service has its own issuer; it is local API coverage, not reset revocation/native evidence.
      const kb = createKbSearchMcpServer({ chatService: env.chatService });
      env.app.use('/fixture-mcp', kb.router);
      const kbSession = kb.issueKbSearchSession(convId, fixture.conv.workspaceId);
      expect(kbSession.mcpServers[0].name).toBe('agent-cockpit-kb-search');
      const response = await fetch(`${env.baseUrl}/fixture-mcp/kb-search/call`, { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kb-search-token': kbSession.token },
        body: JSON.stringify({ tool: 'search_topics', arguments: { query: ANTIGRAVITY_APPLICATION_SEARCHES[1].query, limit: 1 } }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ topics: [{ summary: `Synthetic topic code: ${fixture.expected.split(':')[1]}` }] });
      expect(fixture.receipts).toEqual({ memory: 1, kb: 1 });
      expect(env.chatService.getKbDb(fixture.conv.workspaceId)?.getTopic('synthetic-lookup')?.summary)
        .toBe(`Synthetic topic code: ${fixture.expected.split(':')[1]}`);
      const appKb = env.kbSearchMcp.issueKbSearchSession(convId, fixture.conv.workspaceId);
      expect(await antigravityApplicationKbHttp(env.baseUrl, appKb.token)).toBe(200);
      await env.chatService.setWorkspaceMemoryEnabled(fixture.conv.workspaceId, false);
      expect((await env.request('POST', `/api/chat/conversations/${convId}/reset`, {})).status).toBe(200);
      await env.sessionFinalizers.waitForIdle();
      await env.chatService.setWorkspaceMemoryEnabled(fixture.conv.workspaceId, true);
      expect(await antigravityApplicationMemoryHttp(env.baseUrl, memory.token)).toBe(401);
      expect(await antigravityApplicationKbHttp(env.baseUrl, appKb.token)).toBe(401);
      expect(fixture.receipts.memory).toBe(1);
      expect(env.mockBackend._oneShotCalls).toHaveLength(0);
      await env.chatService.setWorkspaceMemoryEnabled(fixture.conv.workspaceId, false);
      kb.revokeKbSearchSession(convId);
    } finally {
      await adapter.shutdown({ permanent: true });
      await env.chatService.closeKbVectorStores(); env.chatService.closeKbDatabases();
      await destroyChatRouterEnv(env); await fs.rm(workspace, { recursive: true, force: true });
      if (previousPort === undefined) delete process.env.PORT; else process.env.PORT = previousPort;
    }
  });
});

describe('governed MCP lifecycle probe policy', () => {
  const governedResults = (): AntigravityMcpGovernedResults => ({
    stage: 'complete', passed: true, cleanupVerified: true, inferenceAttempts: 2, separateProcessorCalls: 1,
    permissionsAllowed: 4, governedNotePersisted: true, kbDocumentIngested: true, staleDecisionRejected: true,
    workspaceDisabledRejected: true, shutdownRevoked: true, restartRotated: true, instructionsRefreshed: true,
    resetRevoked: true, archiveRevoked: true, deleteRevoked: true,
  });

  test('validates ANTIGRAVITY_MCP_SCOPE selection and rejects unknown scopes', () => {
    expect(validateAntigravityMcpApplicationProbe({ ANTIGRAVITY_MCP_APPLICATION_PROBE: '1' }, 'darwin', 'arm64', 'v26.0.0')).toBe('search');
    expect(validateAntigravityMcpApplicationProbe({ ANTIGRAVITY_MCP_APPLICATION_PROBE: '1', ANTIGRAVITY_MCP_SCOPE: 'governed' }, 'darwin', 'arm64', 'v26.0.0')).toBe('governed');
    expect(() => validateAntigravityMcpApplicationProbe({ ANTIGRAVITY_MCP_APPLICATION_PROBE: '1', ANTIGRAVITY_MCP_SCOPE: 'all' }, 'darwin', 'arm64', 'v26.0.0')).toThrow();
  });

  test('admits only exact predefined write/read MCP permissions per turn and rejects unexpected arguments or non-loopback KB URLs', async () => {
    const card = (name: string, args: unknown): BrowserStreamFrame => ({
      type: 'tool_activity', tool: 'AskUserQuestion', id: 'opaque-gov-decision', decisionBound: true, isQuestion: true,
      questions: [{ question: `Allow this MCP tool once?\n${name}\n${JSON.stringify(args)}`,
        options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: false }],
    });
    expect(antigravityMcpGovernedPermission(
      card('mcp_agent-cockpit-memory_memory_note', { content: 'rule-1', type: 'project', toolSummary: 'Save note' }),
      { turn: 1, noteContent: 'rule-1', ingestFilePath: '/tmp/doc.md' },
    )).toEqual({ decisionId: 'opaque-gov-decision', name: 'mcp_agent-cockpit-memory_memory_note' });
    expect(antigravityMcpGovernedPermission(
      card('mcp_agent-cockpit-kb-search_kb_ingest', { file_path: '/tmp/doc.md' }),
      { turn: 1, noteContent: 'rule-1', ingestFilePath: '/tmp/doc.md' },
    )).toEqual({ decisionId: 'opaque-gov-decision', name: 'mcp_agent-cockpit-kb-search_kb_ingest' });
    expect(antigravityMcpGovernedPermission(
      card('mcp_agent-cockpit-kb-search_get_source_range', { raw_id: 'raw-1', start_unit: 1, end_unit: 3 }),
      { turn: 2, searchQuery: 'q', rawId: 'raw-1', endUnit: 3 },
    )).toEqual({ decisionId: 'opaque-gov-decision', name: 'mcp_agent-cockpit-kb-search_get_source_range' });

    expect(() => antigravityMcpGovernedPermission(
      card('mcp_agent-cockpit-kb-search_kb_ingest', { file_path: '/etc/passwd' }),
      { turn: 1, noteContent: 'rule-1', ingestFilePath: '/tmp/doc.md' },
    )).toThrow();
    expect(() => antigravityMcpGovernedPermission(
      card('mcp_agent-cockpit-memory_memory_note', { content: 'rule-1' }),
      { turn: 2, searchQuery: 'q', rawId: 'raw-1', endUnit: 1 },
    )).toThrow();
    await expect(antigravityApplicationKbHttp('https://127.0.0.1:12345', 'private-token')).rejects.toThrow();
    await expect(antigravityApplicationKbHttp('http://external.invalid', 'private-token')).rejects.toThrow();
  });

  test('governed report sanitizes private fields and keeps Antigravity strict Memory false', () => {
    const report = antigravityMcpGovernedReport(Object.assign(governedResults(), {
      privateToken: 'secret-token', privatePrompt: 'secret-prompt',
    }), 'd'.repeat(64));
    expect(JSON.stringify(report)).not.toMatch(/secret-token|secret-prompt/);
    expect(report).toMatchObject({
      passed: true, writeGovernanceCertified: true, kbTokenRevocationCertified: true,
      separateMemoryProcessorHarness: 'codex', antigravityStrictMemoryCertified: false,
      ollamaSemanticSearchCertified: false, escapedChildContainmentCertified: false,
    });
    expect(() => antigravityMcpGovernedReport({ ...governedResults(), archiveRevoked: false }, 'd'.repeat(64))).toThrow();
    expect(() => antigravityMcpGovernedReport({ ...governedResults(), inferenceAttempts: 3 }, 'd'.repeat(64))).toThrow();
  });
});
