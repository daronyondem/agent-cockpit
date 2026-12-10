jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'), resolveAntigravityChatRuntime: jest.fn(),
}));

import fs from 'fs/promises';
import path from 'path';
import type { AntigravityRpcMessage, AntigravityRuntimeFactory, CliProfile, MemoryUpdateEvent } from '../src/types';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { BackendCleanupError } from '../src/services/backends/base';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { WorkspaceContextScheduler, WorkspaceContextService } from '../src/services/workspaceContext/service';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';
import { chatCandidate, chatRuntime, deferred, nextTick, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

// Real services, files and production ACP decoder over memory pipes; no native/model acceptance.
let env: ChatRouterEnv, adapter: AntigravityAdapter, service: WorkspaceContextService;
let workspace: string, workspaceId: string, conversationId: string, profile: CliProfile, now: Date;
let fixtures: ChatRuntimeFixture[], updates: MemoryUpdateEvent[], sourceReads: Array<{ path: string; content: string }>;
let start: jest.MockedFunction<AntigravityRuntimeFactory>, nextRuntime: Parameters<typeof chatRuntime>[1];
let started: ReturnType<typeof deferred<ChatRuntimeFixture>>, onUpdate: () => Promise<void>;
let cleanupFailureExpected: boolean;
const resolver = jest.mocked(resolveAntigravityChatRuntime);
const prompts = (native: ChatRuntimeFixture) => native.requests.filter(request => request.method === 'session/prompt');
const promptText = (request: AntigravityRpcMessage) => (request.params!.prompt as Array<{ text: string }>)[0].text;
const actions = (files: unknown) => `\n\n\`\`\`workspace-context-memory-actions\n${JSON.stringify({ acceptedMemoryFiles: files })}\n\`\`\``;
const noActions = () => ({ prompt: (request: AntigravityRpcMessage, native: ChatRuntimeFixture) => {
  native.text('No fixture updates needed.'); native.finish(request);
} });

async function bounded<Value>(pending: Promise<Value>): Promise<Value> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([pending, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Context fixture checkpoint exceeded 2 seconds')), 2_000);
    })]);
  } finally { clearTimeout(timer); }
}
async function enable(memory = false) {
  await env.chatService.setWorkspaceContextEnabled(workspaceId, true);
  if (memory) await env.chatService.setWorkspaceMemoryEnabled(workspaceId, true);
}
async function note(hint: string) {
  // Synthetic inbox input for this test, not persistent agent memory or a fallback store.
  return env.chatService.addMemoryNoteEntry(workspaceId, { source: 'memory-note', filenameHint: hint,
    content: `---\nname: ${hint}\ndescription: Synthetic fixture\ntype: project\n---\n\n${hint} owns verification.\n` });
}
async function inbox() { return (await env.chatService.getWorkspaceMemory(workspaceId))!.files.map(file => file.filename); }
async function message(content = 'Synthetic Context source.') { await env.chatService.addMessage(conversationId, 'user', content, 'antigravity'); }
async function cursors() {
  const state = await service.getState(workspaceId);
  return [state.lastCompletedAt, state.lastScanCompletedAt, state.lastMaintenanceCompletedAt];
}
function assertProcessor(native: ChatRuntimeFixture, effort = 'low') {
  expect(native.runtime).toBeInstanceOf(AntigravityNativeRuntime);
  expect(native.requests.filter(request => request.method === 'session/new')).toHaveLength(1);
  expect(native.requests.some(request => ['session/load', 'session/resume'].includes(request.method || ''))).toBe(false);
  expect(native.config().find(option => option.id === 'model')?.currentValue).toBe('native-model');
  expect(native.config().find(option => option.id === 'thought_level')?.currentValue).toBe(effort);
  expect(prompts(native)).toHaveLength(1); expect(native.stop).toHaveBeenCalledTimes(1);
  expect(native.runtime.isClosed).toBe(true);
}
function writingReply(output = 'Updated synthetic context.' + actions([])): Parameters<typeof chatRuntime>[1] {
  return { prompt: (request, native) => {
    void (async () => {
      const text = promptText(request);
      const instruction = text.match(/^Workspace Context instructions: (.+)$/m)![1];
      const contextDir = text.match(/^Workspace Context markdown folder: (.+)$/m)![1];
      const listed = text.split('\n').filter(line => line.startsWith('- /')).map(line => line.slice(2));
      const memories = [...text.matchAll(/^- [^\n]+\.md: (\/[^\n]+)$/gm)].map(match => match[1]);
      for (const file of [instruction, ...listed, ...memories]) {
        expect(path.resolve(file).startsWith(env.tmpDir + path.sep)).toBe(true);
        native.update({ sessionUpdate: 'tool_call', toolCallId: `read-${sourceReads.length}`, kind: 'read', status: 'completed', title: 'Read fixture source' });
        sourceReads.push({ path: file, content: await fs.readFile(file, 'utf8') });
      }
      const destination = path.join(contextDir, 'fixture-context.md'), content = '# Synthetic Context\nSOURCE_READ_AND_WRITTEN\n';
      expect(contextDir).toBe(service.getContextFilesDir(workspaceId));
      await fs.writeFile(destination, content);
      native.update({ sessionUpdate: 'tool_call', toolCallId: 'context-edit', kind: 'edit', status: 'completed', title: 'Write fixture context',
        content: [{ type: 'diff', path: destination, oldText: null, newText: content }] });
      native.text(output.slice(0, 10)); native.text(output.slice(10)); native.finish(request);
    })().catch(error => native.fail(request, String(error)));
  } };
}

beforeEach(async () => {
  fixtures = []; updates = []; sourceReads = []; nextRuntime = noActions(); started = deferred();
  onUpdate = async () => {}; cleanupFailureExpected = false;
  resolver.mockReset().mockImplementation(async options => chatCandidate(options));
  env = await createChatRouterEnv({ configureDefaultCli: false });
  workspace = path.join(env.tmpDir, 'workspace'); await fs.mkdir(workspace);
  profile = { id: 'antigravity-context-fixture', name: 'Memory ACP Context fixture', harness: 'antigravity',
    authMode: 'account', command: '/synthetic/agy', createdAt: '', updatedAt: '' };
  start = jest.fn(async (candidate, _signal, own) => {
    const native = chatRuntime(candidate, nextRuntime); fixtures.push(native); own(native.runtime); started.resolve(native); return native.runtime;
  });
  adapter = new AntigravityAdapter({ sessions: new AntigravitySessions(start), workingDir: workspace });
  env.backendRegistry.register(adapter);
  await env.chatService.saveSettings({ ...(await env.chatService.getSettings()), cliProfiles: [profile], workspaceContext: {
    cliProfileId: profile.id, cliModel: 'native-model', cliEffort: 'low', scanIntervalMinutes: 5, cliConcurrency: 1,
    maintenanceIntervalHours: 1, maintenanceCliConcurrency: 1,
  } });
  const conversation = await env.chatService.createConversation('Context fixture', workspace, 'antigravity', undefined, undefined, profile.id);
  workspaceId = conversation.workspaceId; conversationId = conversation.id; now = new Date();
  service = new WorkspaceContextService({ chatService: env.chatService, backendRegistry: env.backendRegistry,
    now: () => now, minVisibleNoSourceRunMs: 0, emitUpdate: () => onUpdate(),
    emitMemoryUpdate: (_id, event) => { updates.push(event); } });
});
afterEach(async () => {
  onUpdate = async () => {};
  await service.stopWorkspace(workspaceId);
  const shutdown = bounded(adapter.shutdown());
  if (cleanupFailureExpected) await expect(shutdown).rejects.toThrow(/cleanup failed/);
  else await shutdown;
  expect(service.isRunning(workspaceId)).toBe(false);
  await destroyChatRouterEnv(env); jest.restoreAllMocks();
});

describe('Antigravity Workspace Context through production service and memory ACP', () => {
  test('disabled Context creates no scaffolding or managed instructions and never resolves a runtime', async () => {
    await message();
    expect(await service.processWorkspace(workspaceId)).toMatchObject({ skippedReason: 'disabled' });
    await expect(fs.stat(service.getWorkspaceContextDir(workspaceId))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(path.join(workspace, 'AGENTS.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
  });

  test('zero-source initial scan persists completion and cadence without model discovery or prompting', async () => {
    await enable();
    expect(await service.processWorkspace(workspaceId)).toMatchObject({ source: 'initial_scan', filesConsidered: 0 });
    expect(await service.getState(workspaceId)).toMatchObject({ lastScanCompletedAt: now.toISOString(),
      lastRun: { status: 'completed', filesConsidered: 0 } });
    expect(await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8')).toContain(service.getInstructionPath(workspaceId));
    expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
  });

  test('global profile, named model and low effort reach the production runtime and streamed result', async () => {
    await enable(); await message();
    expect(await service.processWorkspace(workspaceId)).toMatchObject({ filesConsidered: 1, summary: 'No fixture updates needed.' });
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ cwd: workspace, profile: expect.objectContaining({ id: profile.id }) }));
    assertProcessor(fixtures[0]); expect(start).toHaveBeenCalledTimes(1);
  });

  test('explicit workspace profile/model/high effort overrides global low without altering saved choices', async () => {
    const override = { ...profile, id: 'context-override' };
    await env.chatService.saveSettings({ ...(await env.chatService.getSettings()), cliProfiles: [profile, override] });
    const selection = { processorMode: 'override' as const, cliProfileId: override.id, cliModel: 'native-model', cliEffort: 'high' as const };
    await env.chatService.setWorkspaceContextSettings(workspaceId, selection); await enable(); await message();
    await service.processWorkspace(workspaceId);
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ profile: expect.objectContaining({ id: override.id }) }));
    expect(await env.chatService.getWorkspaceContextSettings(workspaceId)).toMatchObject(selection);
    expect((await env.chatService.getSettings()).workspaceContext?.cliEffort).toBe('low'); assertProcessor(fixtures[0], 'high');
  });

  test('actual uploaded/session source plan and instructions are read and context is written only inside the fixture prompt', async () => {
    await enable(); const upload = path.join(workspace, 'uploaded.txt'); await fs.writeFile(upload, 'EXACT_UPLOAD_SOURCE');
    await message(`Synthetic request\n[Uploaded files: ${upload}]`); nextRuntime = writingReply();
    await expect(fs.stat(path.join(service.getContextFilesDir(workspaceId), 'fixture-context.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await service.processWorkspace(workspaceId, { source: 'manual_catchup', forceAll: true })).toMatchObject({ filesConsidered: 2 });
    const session = env.chatService.getConversationSessionFilePath(workspaceId, conversationId, 1);
    expect(sourceReads.map(read => read.path)).toEqual([service.getInstructionPath(workspaceId), session, upload]);
    expect(sourceReads[2].content).toBe('EXACT_UPLOAD_SOURCE'); expect(sourceReads[1].content).toContain(upload);
    expect(sourceReads[0].content).toContain('Workspace Context');
    expect((await service.readFile(workspaceId, 'fixture-context.md'))?.content).toContain('SOURCE_READ_AND_WRITTEN');
    const report = await fs.readFile(path.join(service.getWorkspaceContextDir(workspaceId), 'runs/latest.md'), 'utf8');
    expect(report).toContain(upload); expect(report).toContain('Updated synthetic context.'); assertProcessor(fixtures[0]);
  });

  test('maintenance consumes only one accepted active inbox file, preserves others/references/assets and emits silent deletion', async () => {
    await enable(true); const accepted = await note('accepted'), pending = await note('pending'), inactive = await note('inactive');
    await env.chatService.patchMemoryEntryMetadata(workspaceId, [{ filename: inactive, patch: { status: 'superseded' } }]);
    const exact = 'Exact reusable instruction\n', bytes = Buffer.from([0, 10, 255, 42]);
    await service.writeReference(workspaceId, 'exact.md', exact); await service.writeAsset(workspaceId, 'fixture.pdf', bytes);
    nextRuntime = writingReply('Folded accepted note.' + actions([accepted]));
    await service.processWorkspace(workspaceId, { source: 'maintenance' });
    const text = promptText(prompts(fixtures[0])[0]); expect(text).toContain(accepted); expect(text).toContain(pending); expect(text).not.toContain(inactive);
    expect(text).toContain('Do not rewrite exact reference documents or binary assets');
    expect(sourceReads.find(read => read.path.endsWith(accepted))?.content).toContain('accepted owns verification');
    expect((await inbox()).sort()).toEqual([pending, inactive].sort());
    expect(await fs.readFile(path.join(service.getReferenceFilesDir(workspaceId), 'exact.md'), 'utf8')).toBe(exact);
    expect(await fs.readFile(path.join(service.getAssetsDir(workspaceId), 'fixture.pdf'))).toEqual(bytes);
    expect(updates).toEqual([expect.objectContaining({ changedFiles: [accepted], displayInChat: false })]);
    expect((await service.getState(workspaceId)).lastRun?.summary).toContain('Consumed 1 Memory entry'); assertProcessor(fixtures[0]);
  });

  test('disabled Memory is excluded from maintenance and its actual inbox file is retained', async () => {
    await enable(true); const filename = await note('disabled'); await env.chatService.setWorkspaceMemoryEnabled(workspaceId, false);
    await service.processWorkspace(workspaceId, { source: 'maintenance' });
    expect(promptText(prompts(fixtures[0])[0])).not.toContain('## Memory Inbox Files');
    expect(await inbox()).toContain(filename); expect(updates).toEqual([]); assertProcessor(fixtures[0]);
  });

  test.each(['missing', 'duplicate', 'unknown', 'malformed', 'wrong shape', 'non-string'])
  ('%s Memory action block fails once, retains the inbox and cursors but does not roll back direct context edits', async failure => {
    await enable(true); const filename = await note('retained'), before = await cursors();
    const valid = actions([filename]);
    const outputs: Record<string, string> = { missing: '', duplicate: valid + valid, unknown: actions(['notes/unknown.md']),
      malformed: '\n```workspace-context-memory-actions\n{broken}\n```', 'wrong shape': actions('not-an-array'), 'non-string': actions([42]) };
    nextRuntime = writingReply('Edited before validation.' + outputs[failure]);
    await expect(service.processWorkspace(workspaceId, { source: 'maintenance' })).rejects.toThrow(/memory action block/i);
    expect(await inbox()).toEqual([filename]); expect(await cursors()).toEqual(before); expect(updates).toEqual([]);
    expect((await service.getState(workspaceId)).lastRun?.status).toBe('failed');
    expect((await service.readFile(workspaceId, 'fixture-context.md'))?.content).toContain('SOURCE_READ_AND_WRITTEN');
    expect(start).toHaveBeenCalledTimes(1); assertProcessor(fixtures[0]);
  });

  test.each(['unknown question', 'failed tool', 'empty result'])('%s fails headlessly once without consuming Memory or advancing cadence', async failure => {
    await enable(true); const filename = await note('retained'), before = await cursors();
    nextRuntime = { prompt: (request, native) => {
      if (failure === 'unknown question') { native.write(question()); return; }
      if (failure === 'failed tool') { native.tool('failed'); return; }
      native.finish(request);
    } };
    await expect(service.processWorkspace(workspaceId, { source: 'maintenance' })).rejects.toThrow(/processor/);
    expect((await service.getState(workspaceId)).lastRun?.status).toBe('failed'); expect(await cursors()).toEqual(before);
    expect(await inbox()).toEqual([filename]); expect(updates).toEqual([]); expect(start).toHaveBeenCalledTimes(1);
    expect(fixtures[0].replies.some(reply => JSON.stringify(reply.result).includes('"accept"'))).toBe(false); assertProcessor(fixtures[0]);
  });

  test('Stop acknowledges before native drain, retains the run lock and inbox, and permits a fresh explicit run only after cleanup', async () => {
    await enable(true); const filename = await note('cancelled'), before = await cursors(), gate = deferred();
    nextRuntime = { closeGate: gate.promise, prompt: (_request, native) => { native.tool(); } };
    const pending = service.processWorkspace(workspaceId, { source: 'maintenance' });
    let settled = false; void pending.then(() => { settled = true; });
    const native = await bounded(started.promise); await bounded(native.waitForRequest('session/prompt'));
    try {
      expect(await bounded(service.stopWorkspace(workspaceId))).toBe(true); await bounded(native.cleanupStarted); await nextTick();
      expect(settled).toBe(false); expect(service.isRunning(workspaceId)).toBe(true);
      expect(await service.processWorkspace(workspaceId)).toMatchObject({ skippedReason: 'already-running' });
      expect(start).toHaveBeenCalledTimes(1); expect(await inbox()).toEqual([filename]);
    } finally { gate.resolve(); await bounded(pending); }
    expect(await pending).toMatchObject({ stopped: true }); expect(await cursors()).toEqual(before);
    expect((await service.getState(workspaceId)).lastRun?.status).toBe('stopped'); assertProcessor(native);
    nextRuntime = writingReply('Fresh explicit maintenance.' + actions([filename]));
    await service.processWorkspace(workspaceId, { source: 'maintenance' });
    expect(await inbox()).toEqual([]); expect(start).toHaveBeenCalledTimes(2); assertProcessor(fixtures[1]);
  });

  test('cleanup rejection after Stop records failed rather than stopped and blocks subsequent native admission', async () => {
    await enable(true); const filename = await note('cleanup-retained'), before = await cursors(), gate = deferred();
    nextRuntime = { closeGate: gate.promise, prompt: (_request, native) => { native.tool(); } };
    const pending = service.processWorkspace(workspaceId, { source: 'maintenance' });
    const failure = expect(pending).rejects.toThrow(/cleanup failed/);
    const native = await bounded(started.promise); await bounded(native.waitForRequest('session/prompt'));
    cleanupFailureExpected = true;
    try { await bounded(service.stopWorkspace(workspaceId)); await bounded(native.cleanupStarted); }
    finally { gate.reject(new Error('Synthetic scope drain failed')); await bounded(failure); }
    expect((await service.getState(workspaceId)).lastRun).toMatchObject({ status: 'failed', errorMessage: expect.stringMatching(/cleanup failed/) });
    expect(await cursors()).toEqual(before); expect(await inbox()).toEqual([filename]); expect(updates).toEqual([]);
    await expect(service.processWorkspace(workspaceId, { source: 'maintenance' })).rejects.toThrow(/admission is closed/);
    expect(start).toHaveBeenCalledTimes(1); expect(prompts(native)).toHaveLength(1);
  });

  test('late Stop during cleanup-failure final state read cannot publish a stopped record over failed', async () => {
    await enable(true); const filename = await note('late-stop'), before = await cursors();
    const closeGate = deferred(), stateGate = deferred(), reading = deferred(); let finalReads = 0;
    const realGetState = service.getState.bind(service);
    jest.spyOn(service, 'getState').mockImplementation(async hash => {
      if (cleanupFailureExpected && fixtures[0]?.stop.mock.calls.length) {
        finalReads += 1;
        if (finalReads === 1) { reading.resolve(); await stateGate.promise; }
      }
      return realGetState(hash);
    });
    nextRuntime = { ...noActions(), closeGate: closeGate.promise };
    const pending = service.processWorkspace(workspaceId, { source: 'maintenance' });
    const failed = pending.then(() => undefined, error => error);
    const native = await bounded(started.promise); await bounded(native.cleanupStarted);
    cleanupFailureExpected = true; closeGate.reject(new Error('Synthetic scope drain failed'));
    try {
      await bounded(reading.promise); expect(await bounded(service.stopWorkspace(workspaceId))).toBe(true);
      expect(finalReads).toBe(1); expect(service.isRunning(workspaceId)).toBe(true);
      expect((await realGetState(workspaceId)).lastRun?.status).toBe('running');
    } finally { stateGate.resolve(); await bounded(failed); }
    expect(await failed).toBeInstanceOf(BackendCleanupError);
    expect((await service.getState(workspaceId)).lastRun).toMatchObject({ status: 'failed', errorMessage: expect.any(String) });
    expect(await cursors()).toEqual(before); expect(await inbox()).toEqual([filename]); expect(updates).toEqual([]);
    expect(start).toHaveBeenCalledTimes(1); expect(prompts(native)).toHaveLength(1);
  });

  test('Stop while zero-source report write is paused never persists completed cadence', async () => {
    await enable(); const before = await cursors(), writing = deferred(), gate = deferred(); let held = false;
    const root = service.getWorkspaceContextDir(workspaceId), realWrite = fs.writeFile.bind(fs);
    const write = jest.spyOn(fs, 'writeFile').mockImplementation(async (file, data, options) => {
      if (!held && path.dirname(String(file)) === path.join(root, 'runs')) {
        held = true; writing.resolve(); await gate.promise;
      }
      return realWrite(file, data, options);
    });
    const pending = service.processWorkspace(workspaceId);
    try {
      await bounded(writing.promise); expect(await bounded(service.stopWorkspace(workspaceId))).toBe(true);
      expect(service.isRunning(workspaceId)).toBe(true);
    } finally { gate.resolve(); await bounded(pending); }
    expect(await pending).toMatchObject({ stopped: true, filesConsidered: 0 });
    expect((await service.getState(workspaceId)).lastRun?.status).toBe('stopped'); expect(await cursors()).toEqual(before);
    const saved = write.mock.calls.filter(([file]) => String(file) === path.join(root, 'state.json'));
    expect(saved.length).toBeGreaterThan(0);
    expect(saved.some(([, data]) => JSON.parse(String(data)).lastRun?.status === 'completed')).toBe(false);
    expect(start).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled();
  });

  test('Stop after first accepted Memory deletion retains the other two and emits only the actual silent deletion', async () => {
    await enable(true); const accepted = [await note('first'), await note('second'), await note('third')], before = await cursors();
    const deleted = deferred(), gate = deferred(), realDelete = env.chatService.deleteMemoryEntry.bind(env.chatService);
    let first = true;
    const deletion = jest.spyOn(env.chatService, 'deleteMemoryEntry').mockImplementation(async (hash, filename) => {
      const result = await realDelete(hash, filename);
      if (first) { first = false; deleted.resolve(); await gate.promise; }
      return result;
    });
    nextRuntime = writingReply('Integrated three synthetic notes.' + actions(accepted));
    const pending = service.processWorkspace(workspaceId, { source: 'maintenance' });
    try {
      await bounded(deleted.promise); expect((await inbox()).sort()).toEqual(accepted.slice(1).sort());
      expect(await bounded(service.stopWorkspace(workspaceId))).toBe(true); expect(updates).toEqual([]);
    } finally { gate.resolve(); await bounded(pending); }
    expect(await pending).toMatchObject({ stopped: true }); expect(deletion).toHaveBeenCalledTimes(1);
    expect(deletion).toHaveBeenCalledWith(workspaceId, accepted[0]); expect((await inbox()).sort()).toEqual(accepted.slice(1).sort());
    expect(updates).toEqual([expect.objectContaining({ changedFiles: [accepted[0]], displayInChat: false })]);
    expect((await service.getState(workspaceId)).lastRun?.status).toBe('stopped'); expect(await cursors()).toEqual(before);
    expect((await service.readFile(workspaceId, 'fixture-context.md'))?.content).toContain('SOURCE_READ_AND_WRITTEN');
    expect(start).toHaveBeenCalledTimes(1); assertProcessor(fixtures[0]);
  });

  test.each([0, 1_000])('Stop during zero-source visibility (%i ms) records stopped and never advances the scan cursor', async visibleMs => {
    await enable(); const visible = deferred(); let stopping: Promise<boolean> | undefined, observed = false;
    service = new WorkspaceContextService({ chatService: env.chatService, backendRegistry: env.backendRegistry,
      now: () => now, minVisibleNoSourceRunMs: visibleMs, emitUpdate: async () => {
        if (observed || !service.isRunning(workspaceId)) return;
        const state = await service.getState(workspaceId);
        if (state.lastRun?.summary !== 'No source changes found; completing this scan.') return;
        observed = true; visible.resolve();
        if (visibleMs === 0) { stopping = service.stopWorkspace(workspaceId); await stopping; }
      } });
    const before = await cursors(), pending = service.processWorkspace(workspaceId);
    await bounded(visible.promise); if (visibleMs > 0) { await nextTick(); stopping = service.stopWorkspace(workspaceId); }
    expect(await bounded(stopping!)).toBe(true); expect(await bounded(pending)).toMatchObject({ stopped: true, filesConsidered: 0 });
    expect((await service.getState(workspaceId)).lastRun?.status).toBe('stopped'); expect(await cursors()).toEqual(before);
    expect(start).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled();
  });

  test('timer-free scheduler ticks honor scan/maintenance cadence, prune seven-day history/logs, and never infer when disabled', async () => {
    await enable(); await service.processWorkspace(workspaceId);
    const root = service.getWorkspaceContextDir(workspaceId), state = await service.getState(workspaceId);
    await fs.writeFile(path.join(root, 'state.json'), JSON.stringify({ ...state, lastMaintenanceCompletedAt: now.toISOString() }));
    const scheduler = new WorkspaceContextScheduler({ chatService: env.chatService, processor: service, now: () => now });
    await scheduler.tick(); expect(start).not.toHaveBeenCalled(); await message();
    async function tickUntilDone(source: string) {
      const done = deferred(); onUpdate = async () => {
        if (!service.isRunning(workspaceId) && (await service.getState(workspaceId)).lastRun?.source === source) done.resolve();
      };
      await scheduler.tick(); await bounded(done.promise); onUpdate = async () => {};
    }
    now = new Date(now.getTime() + 6 * 60_000); await tickUntilDone('scheduled');
    expect((await service.getState(workspaceId)).lastRun).toMatchObject({ source: 'scheduled', status: 'completed' });
    expect(start).toHaveBeenCalledTimes(1); await env.chatService.setWorkspaceContextSettings(workspaceId, { scanIntervalMinutes: 1440 });
    const old = new Date(now.getTime() - 8 * 24 * 60 * 60_000).toISOString(), oldName = old.replace(/[:.]/g, '-') + '-scheduled.md';
    await fs.writeFile(path.join(root, 'runs', oldName), '# Expired fixture run');
    const recent = await service.getState(workspaceId);
    await fs.writeFile(path.join(root, 'state.json'), JSON.stringify({ ...recent, runs: [...recent.runs, {
      runId: 'expired', source: 'scheduled', status: 'completed', startedAt: old, completedAt: old, filesConsidered: 0, summary: 'Old',
    }] }));
    now = new Date(now.getTime() + 65 * 60_000); await tickUntilDone('maintenance');
    expect((await service.getState(workspaceId)).lastRun).toMatchObject({ source: 'maintenance', status: 'completed' });
    expect((await service.getState(workspaceId)).runs.map(run => run.runId)).not.toContain('expired');
    await expect(fs.stat(path.join(root, 'runs', oldName))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(path.join(root, 'runs/latest.md'), 'utf8')).toContain('- Source: maintenance'); expect(start).toHaveBeenCalledTimes(2);
    await env.chatService.setWorkspaceContextEnabled(workspaceId, false); now = new Date(now.getTime() + 2 * 24 * 60 * 60_000);
    await scheduler.tick(); expect(start).toHaveBeenCalledTimes(2); expect(resolver).toHaveBeenCalledTimes(2);
  });
});
