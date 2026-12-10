import { pathToFileURL } from 'url';
import path from 'path';
import AdmZip from 'adm-zip';
import {
  ANTIGRAVITY_KB_CAPTURE_BYTES, ANTIGRAVITY_KB_MAX_PROMPTS, ANTIGRAVITY_KB_SHA256,
  ANTIGRAVITY_KB_TEXT, ANTIGRAVITY_KB_TOTAL_MS, AntigravityKbBudget, AntigravityKbObservation,
  antigravityKbFixtures, antigravityKbLocalEmbedding, antigravityKbObservedOwners, antigravityKbOfficeCommands, antigravityKbReport, antigravityKbResults,
  assertAntigravityKbOwnerGone, cleanupAntigravityKbProbe, selectAntigravityKbModel, antigravityKbBounded,
  validateAntigravityKbBuild, validateAntigravityKbOfficeBuffer, validateAntigravityKbProbe, type AntigravityKbResults,
} from '../scripts/probe-antigravity-kb';
import type { AntigravityProcessIdentity, AntigravityRpcMessage } from '../src/types';

function complete(): AntigravityKbResults {
  const results = antigravityKbResults();
  for (const key of Object.keys(results)) if (typeof results[key as keyof typeof results] === 'boolean') {
    (results as unknown as Record<string, unknown>)[key] = true;
  }
  return { ...results, stage: 'complete', calls: 10, prompts: 11, nativeSessions: 12, entryCount: 3, topicCount: 2, revokedStatus: 401 };
}
const helper = 'a'.repeat(64), revision = 'b'.repeat(40);
const identity = (pid: number, started = `${pid}000`): AntigravityProcessIdentity => ({
  pid, started, startMicros: started, parent: 1, group: pid, uid: 501, realUid: 501, zombie: false, marked: false,
});
function opened(owner: AntigravityKbObservation): void {
  owner.outgoing('initialize', {}, 101); owner.outgoing('session/new', {}, 101);
  owner.response('session/new', { sessionId: 'PRIVATE_SESSION' });
}
function prompt(owner: AntigravityKbObservation, text: string, sessionId = 'PRIVATE_SESSION'): void {
  owner.outgoing('session/prompt', { sessionId, prompt: [{ type: 'text', text }] }, 101);
}
function tool(status: string, rawOutput?: Record<string, unknown>): AntigravityRpcMessage {
  return { jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'PRIVATE_SESSION', update: {
    sessionUpdate: 'tool_call_update', toolCallId: 'PRIVATE_TOOL', status, ...(rawOutput ? { rawOutput } : {}),
  } } };
}

describe('Antigravity TEXT KB preflight and fixed receipts', () => {
  test('requires exact opt-in, Node 26, native macOS arm64 and no updater test mode', () => {
    const env = { ANTIGRAVITY_KB_PROBE: '1' };
    expect(() => validateAntigravityKbProbe(env, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();
    for (const args of [
      [{}, 'darwin', 'arm64', 'v26.0.0'], [env, 'linux', 'arm64', 'v26.0.0'],
      [env, 'darwin', 'x64', 'v26.0.0'], [env, 'darwin', 'arm64', 'v22.22.3'],
      [{ ...env, AUTO_UPDATER_TEST_MODE: '1' }, 'darwin', 'arm64', 'v26.0.0'],
    ] as const) expect(() => validateAntigravityKbProbe(args[0], args[1], args[2], args[3])).toThrow();
  });
  test('admits only pinned installed build and packaged helper evidence', () => {
    expect(() => validateAntigravityKbBuild(ANTIGRAVITY_KB_SHA256, helper)).not.toThrow();
    expect(() => validateAntigravityKbBuild('c'.repeat(64), helper)).toThrow();
    expect(() => validateAntigravityKbBuild(ANTIGRAVITY_KB_SHA256, 'PRIVATE_HELPER_PATH')).toThrow();
  });
  test('selects only owned catalog values, preferring its default and low when supported', () => {
    const first = { id: 'native-first', label: 'First', family: 'native' };
    const selected = { id: 'native-default', label: 'Default', family: 'native', default: true,
      supportedEffortLevels: ['low', 'high'] as ('low' | 'high')[] };
    expect(selectAntigravityKbModel([first, selected])).toEqual({ model: 'native-default', effort: 'low' });
    expect(selectAntigravityKbModel([first])).toEqual({ model: 'native-first' });
    expect(() => selectAntigravityKbModel([])).toThrow();
  });
  test('report cannot expose native text, private IDs, tokens, paths or failures', () => {
    const results = Object.assign(complete(), { token: 'PRIVATE_TOKEN', sessionId: 'PRIVATE_ID', native: 'PRIVATE_PROSE',
      failure: 'PRIVATE_EXCEPTION', env: { HOME: 'PRIVATE_HOME' } });
    const report = antigravityKbReport(results, helper, revision);
    expect(JSON.stringify(report)).not.toMatch(/PRIVATE_/);
    expect(report).toMatchObject({ passed: true, text: true, media: false, cliVersion: '1.5.9', helperSha256: helper,
      revision, promptLimit: 30, aggregateDeadlineMs: 900_000, realAdapter: true, sharedTerminalAuth: true,
      pdfLocalBackupRaster: true, promptRetried: false, browserCertified: false, otherPlatformsCertified: false,
      restrictedMemoryCertified: false, escapedChildContainmentCertified: false, accountIsolationCertified: false });
  });
  test('every required receipt, cleanup and count gates successful reports', () => {
    const results = complete();
    for (const key of Object.keys(results)) if (typeof results[key as keyof typeof results] === 'boolean' && key !== 'passed') {
      expect(() => antigravityKbReport({ ...results, [key]: false }, helper, revision)).toThrow();
    }
    for (const change of [{ stage: 'digest' as const }, { prompts: 31 }, { prompts: 0 }, { calls: 0 },
      { nativeSessions: 1 }, { entryCount: 0 }, { topicCount: 0 }, { revokedStatus: 403 }]) {
      expect(() => antigravityKbReport({ ...results, ...change }, helper, revision)).toThrow();
    }
    expect(() => antigravityKbReport(results, undefined, revision)).toThrow();
    expect(() => antigravityKbReport(results, helper, undefined)).toThrow();
    expect(antigravityKbReport(antigravityKbResults(), 'PRIVATE', 'PRIVATE')).toMatchObject({
      passed: false, helperSha256: null, revision: null, prompts: 0,
    });
  });
});

describe('native pre-dispatch budgets and private captures', () => {
  test('bounded observation awaits fast outcomes and rejects stalled cleanup without claiming drain', async () => {
    await expect(antigravityKbBounded(Promise.resolve('ready'), 1000)).resolves.toBe('ready');
    await expect(antigravityKbBounded(new Promise(() => {}), 1)).rejects.toThrow('retain private scratch');
  });
  test('scoped native observer rejects external tools and paths before granting execution', () => {
    const owner = new AntigravityKbObservation('digest', ['synthetic'], new Set(), { root: '/tmp/synthetic', cwd: '/tmp/synthetic/knowledge' });
    opened(owner); prompt(owner, 'synthetic');
    const frame = (name: string, input: Record<string, unknown>) => ({ jsonrpc: '2.0' as const, method: 'session/update',
      params: { sessionId: 'PRIVATE_SESSION', update: { sessionUpdate: 'tool_call', toolCallId: name,
        name, status: 'in_progress', rawInput: input } } });
    expect(() => owner.incoming(frame('fetch', { url: 'https://example.com' }))).toThrow();
    expect(() => owner.incoming(frame('run_command', { CommandLine: '/bin/cat /etc/passwd' }))).toThrow();
    expect(() => owner.incoming(frame('read_file', { Path: '/etc/passwd' }))).toThrow();
    expect(() => owner.incoming(frame('read_file', { Path: '../../../etc/passwd' }))).toThrow();
    expect(() => owner.incoming(frame('read_file', { Path: '/tmp/synthetic/knowledge/entry.md' }))).not.toThrow();
    expect(() => owner.incoming(frame('mcp_agent-cockpit-kb-search_kb_ingest', { file_path: '/etc/passwd' }))).toThrow();
  });

  test('dream directory inspection admits only exact bounded read-only commands, not shell expansion', () => {
    const owner = new AntigravityKbObservation('dream', ['synthetic'], new Set(), { root: '/tmp/synthetic', cwd: '/tmp/synthetic/knowledge' });
    opened(owner); prompt(owner, 'synthetic');
    const frame = (command: string): AntigravityRpcMessage => ({ jsonrpc: '2.0', method: 'session/update',
      params: { sessionId: 'PRIVATE_SESSION', update: { sessionUpdate: 'tool_call', toolCallId: command,
        name: 'run_command', status: 'in_progress', rawInput: { CommandLine: command } } } });
    expect(() => owner.incoming(frame('ls -la topics || ls -la'))).not.toThrow();
    expect(() => owner.incoming(frame('ls -la /Users'))).toThrow();
    expect(() => owner.incoming(frame('ls; curl https://example.com'))).toThrow();
    expect(() => owner.incoming(frame('ls $(cat /etc/passwd)'))).toThrow();
  });
  test('admits precisely 30 prompts and rejects expired work before increasing count', () => {
    const budget = new AntigravityKbBudget(100);
    for (let index = 0; index < ANTIGRAVITY_KB_MAX_PROMPTS; index++) budget.prompt(99);
    expect(() => budget.prompt(99)).toThrow(); expect(budget.prompts).toBe(30);
    const expired = new AntigravityKbBudget(100);
    expect(() => expired.prompt(100)).toThrow(); expect(expired.prompts).toBe(0);
    expect(ANTIGRAVITY_KB_TOTAL_MS).toBe(15 * 60_000);
  });
  test('bounds the actual encoded private JSON capture to 4 MiB', () => {
    const budget = new AntigravityKbBudget();
    const payload = 'x'.repeat(ANTIGRAVITY_KB_CAPTURE_BYTES - 3);
    budget.capture(payload);
    expect(() => budget.capture('extra')).toThrow(); expect(budget.frames).toEqual([payload]);
    const oversized = new AntigravityKbBudget();
    expect(() => oversized.capture('x'.repeat(ANTIGRAVITY_KB_CAPTURE_BYTES))).toThrow();
    expect(oversized.frames).toEqual([]);
  });
});

describe('text-only fixtures and bounded local embedding health', () => {
  test('actual Office archive validation rejects media and wrong-format content', () => {
    for (const extension of ['docx', 'pptx'] as const) {
      const zip = new AdmZip();
      zip.addFile(extension === 'docx' ? 'word/document.xml' : 'ppt/slides/slide1.xml', Buffer.from('<synthetic>text</synthetic>'));
      expect(() => validateAntigravityKbOfficeBuffer(zip.toBuffer(), extension)).not.toThrow();
      expect(() => validateAntigravityKbOfficeBuffer(zip.toBuffer(), extension === 'docx' ? 'pptx' : 'docx')).toThrow();
      zip.addFile(extension === 'docx' ? 'word/media/fixture.png' : 'ppt/media/fixture.png', Buffer.from('synthetic media'));
      expect(() => validateAntigravityKbOfficeBuffer(zip.toBuffer(), extension)).toThrow('contains media');
    }
    expect(() => validateAntigravityKbOfficeBuffer(Buffer.from('not an Office file'), 'docx')).toThrow();
  });
  test.each(['pandoc', 'office'])('missing %s fails before file generation, without installs or skips', async missing => {
    const pandoc = require('../src/services/knowledgeBase/pandoc') as typeof import('../src/services/knowledgeBase/pandoc');
    const office = require('../src/services/knowledgeBase/libreOffice') as typeof import('../src/services/knowledgeBase/libreOffice');
    const pandocSpy = jest.spyOn(pandoc, 'detectPandoc').mockResolvedValue({ available: missing !== 'pandoc', binaryPath: '/synthetic/pandoc', version: null, checkedAt: '' });
    const officeSpy = jest.spyOn(office, 'detectLibreOffice').mockResolvedValue({ available: missing !== 'office', binaryPath: '/synthetic/office', checkedAt: '' });
    try { await expect(antigravityKbFixtures('/tmp/unused-ag-kb-fixtures')).rejects.toThrow(/required; no install or skip/); }
    finally { pandocSpy.mockRestore(); officeSpy.mockRestore(); }
  });
  test('Office creation uses text source and an explicit private LibreOffice profile with spaced paths', () => {
    const dir = '/tmp/synthetic office fixture';
    const commands = antigravityKbOfficeCommands(dir, '/usr/local/bin/pandoc', '/Applications/LibreOffice.app/Contents/MacOS/soffice');
    expect(commands[0].args).toEqual(['source.md', '-o', 'fixture.docx']);
    expect(commands[1].args).toEqual(['source.md', '-o', 'fixture.pptx']);
    expect(commands[2].args).toContain(`-env:UserInstallation=${pathToFileURL(path.join(dir, 'private office profile')).href}`);
    expect(commands[2].args).toEqual(expect.arrayContaining(['--headless', '--norestore', '--nolockcheck', '--convert-to', 'pdf', '--outdir', dir]));
    expect(ANTIGRAVITY_KB_TEXT.trim().split('\n').length).toBeLessThanOrEqual(12);
    expect(ANTIGRAVITY_KB_TEXT).not.toMatch(/!\[|<img|http|data:/);
    expect(() => antigravityKbOfficeCommands('relative', '/pandoc', '/office')).toThrow();
  });
  test('health calls only fixed loopback model endpoint with an abortable deadline and verifies 768 finite nonzero values', async () => {
    const vector = Array.from({ length: 768 }, (_, index) => index / 1000);
    const fetcher = jest.fn(async () => new Response(JSON.stringify({ embeddings: [vector] }), { status: 200 }));
    expect(await antigravityKbLocalEmbedding('synthetic health', fetcher as typeof fetch)).toEqual(vector);
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:11434/api/embed');
    expect(JSON.parse(options.body as string)).toEqual({ model: 'nomic-embed-text', input: 'synthetic health' });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });
  test.each([[], [Array(767).fill(0.1)], [Array(768).fill(0)], [Array(768).fill('0.1')],
    [Array(768).fill(0.1), Array(768).fill(0.1)]].map(embeddings => ({ embeddings })))('rejects invalid embedding receipts', async ({ embeddings }) => {
    const fetcher = async () => new Response(JSON.stringify({ embeddings }), { status: 200 });
    await expect(antigravityKbLocalEmbedding('synthetic', fetcher as typeof fetch)).rejects.toThrow();
  });
  test('missing model fails without pulling or installing it', async () => {
    const fetcher = jest.fn(async () => new Response('Missing model', { status: 404 }));
    await expect(antigravityKbLocalEmbedding('synthetic', fetcher as typeof fetch)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('unchanged native prompts, session ownership and tool-read receipts', () => {
  test('same-session glean preserves each original prompt and never permits replay', () => {
    const owner = new AntigravityKbObservation('digest', ['Service extraction', 'Service glean'], new Set()); opened(owner);
    prompt(owner, 'Service extraction'); prompt(owner, 'Service glean'); owner.accepted(2);
    expect(() => prompt(owner, 'Service glean')).toThrow();
    expect(() => owner.outgoing('session/load', {}, 101)).toThrow();
    expect(() => owner.outgoing('session/new', {}, 101)).toThrow();
  });
  test('metadata allows initialization/config only and cannot spend a prompt', () => {
    const owner = new AntigravityKbObservation('metadata', [], new Set()); opened(owner);
    owner.outgoing('session/set_config_option', {}, 101); owner.accepted();
    expect(() => prompt(owner, 'Hidden auth inference')).toThrow();
  });
  test('rejects changed text, media blocks, different process/session and reused native owner', () => {
    for (const blocks of [[{ type: 'text', text: 'Rewritten' }], [{ type: 'image', data: 'bytes' }]]) {
      const owner = new AntigravityKbObservation('digest', ['Original'], new Set()); opened(owner);
      expect(() => owner.outgoing('session/prompt', { sessionId: 'PRIVATE_SESSION', prompt: blocks }, 101)).toThrow();
    }
    const sessions = new Set<string>(), owner = new AntigravityKbObservation('digest', ['Original'], sessions); opened(owner);
    expect(() => prompt(owner, 'Original', 'replacement')).toThrow();
    expect(() => owner.outgoing('initialize', {}, 102)).toThrow();
    expect(() => opened(new AntigravityKbObservation('fresh', ['Fresh'], sessions))).toThrow();
  });
  test('sparse completed command requires exact correlated command and structured successful exit', () => {
    const owner = new AntigravityKbObservation('verify', ['Read'], new Set()); opened(owner); prompt(owner, 'Read');
    owner.incoming({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'PRIVATE_SESSION', update: {
      sessionUpdate: 'tool_call', toolCallId: 'PRIVATE_TOOL', name: 'run_command', status: 'pending',
      rawInput: { CommandLine: '/bin/cat synthetic/text.md synthetic/entry.md' },
    } } });
    owner.incoming(tool('completed'));
    expect(owner.completedTool('run_command', '/bin/cat synthetic/text.md synthetic/entry.md')).toBe(false);
    owner.incoming(tool('completed', { exit_code: 0 }));
    expect(owner.completedTool('run_command', '/bin/cat synthetic/text.md synthetic/entry.md')).toBe(true);
    expect(owner.completedTool('run_command', '/bin/cat private/auth')).toBe(false);
    expect(() => owner.incoming({ jsonrpc: '2.0', id: 1, method: 'unknown/callback', params: {} })).toThrow();
    owner.invalid = true; expect(() => owner.accepted()).toThrow();
  });
});

describe('awaited drain, identity receipts and failure retention', () => {
  test('captures native descendants only, not unrelated processes or zombie children', () => {
    const root = identity(101), child = { ...identity(102), parent: 101 }, grandchild = { ...identity(103), parent: 102 };
    expect(antigravityKbObservedOwners([root, child, grandchild, identity(201), { ...identity(104), parent: 103, zombie: true }], 101))
      .toEqual([root, child, grandchild]);
    expect(() => antigravityKbObservedOwners([], 101)).toThrow();
  });
  test('waits for drain then receipts before deletion', async () => {
    const order: string[] = []; let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const cleanup = cleanupAntigravityKbProbe(async () => { order.push('shutdown'); await pending; order.push('drained'); },
      async () => { order.push('receipts'); }, async () => { order.push('remove'); });
    expect(order).toEqual(['shutdown']); release(); await cleanup;
    expect(order).toEqual(['shutdown', 'drained', 'receipts', 'remove']);
  });
  test.each(['drain', 'receipts'])('failed %s retains private evidence', async phase => {
    const receipts = jest.fn(async () => { if (phase === 'receipts') throw new Error('unproved'); }), remove = jest.fn();
    await expect(cleanupAntigravityKbProbe(async () => { if (phase === 'drain') throw new Error('unproved'); }, receipts, remove)).rejects.toThrow('unproved');
    expect(remove).not.toHaveBeenCalled(); if (phase === 'drain') expect(receipts).not.toHaveBeenCalled();
  });
  test('cancel evidence requires actual observed PID/start absence, including stopped owners', () => {
    const observed = [identity(101)];
    expect(() => assertAntigravityKbOwnerGone(observed, [])).not.toThrow();
    expect(() => assertAntigravityKbOwnerGone([], [])).toThrow();
    expect(() => assertAntigravityKbOwnerGone(observed, [{ ...observed[0], stopped: true }])).toThrow();
    expect(() => assertAntigravityKbOwnerGone(observed, [identity(101, 'replacement-start')])).not.toThrow();
  });
});
