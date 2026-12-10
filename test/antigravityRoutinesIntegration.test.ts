jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'), resolveAntigravityChatRuntime: jest.fn(),
}));
jest.mock('../src/services/backends/antigravityNativeHelper', () => ({
  ...jest.requireActual('../src/services/backends/antigravityNativeHelper'), resolveAntigravityNativeHelper: jest.fn(),
}));

import fs from 'fs/promises';
import path from 'path';
import type { AntigravityRpcMessage, AntigravityRuntimeFactory, CliProfile } from '../src/types';
import type { RoutineManifest, RoutineRunRecord } from '../src/contracts/routines';
import { createRoutineRouter } from '../src/routes/chat/routineRoutes';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { BackendCleanupError } from '../src/services/backends/base';
import { RoutinesScheduler, RoutinesService } from '../src/services/routines/service';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';
import { chatCandidate, chatRuntime, deferred, nextTick, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

// Real services/routes/files and production ACP decoding over memory pipes. All fixture file writes
// below are deterministic simulation, not native tool execution or model-judgment evidence.
let env: ChatRouterEnv, adapter: AntigravityAdapter, service: RoutinesService;
let workspace: string, workspaceId: string, conversationId: string, profile: CliProfile, now: Date;
let fixtures: ChatRuntimeFixture[], sourceReads: Array<{ path: string; content: string }>;
let start: jest.MockedFunction<AntigravityRuntimeFactory>, nextRuntime: Parameters<typeof chatRuntime>[1];
let started: ReturnType<typeof deferred<ChatRuntimeFixture>>, written: ReturnType<typeof deferred<void>>;
let notify: jest.Mock, jobs: Array<Promise<RoutineRunRecord | null>>, pending: Set<Promise<RoutineRunRecord | null>>;
let cleanupFailureExpected: boolean;
const resolver = jest.mocked(resolveAntigravityChatRuntime), helper = jest.mocked(resolveAntigravityNativeHelper);
const prompts = (native: ChatRuntimeFixture) => native.requests.filter(request => request.method === 'session/prompt');
const promptText = (request: AntigravityRpcMessage) => (request.params!.prompt as Array<{ text: string }>)[0].text;
const route = (suffix = '') => `/antigravity-routines-fixture/workspaces/${workspaceId}/routines${suffix}`;

async function bounded<Value>(promise: Promise<Value>): Promise<Value> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Routine fixture checkpoint exceeded 2 seconds')), 2_000);
    })]);
  } finally { clearTimeout(timer); }
}
function outcome<Value>(promise: Promise<Value>) {
  const state: { settled: boolean; value?: Value; error?: unknown } = { settled: false };
  const done = promise.then(value => { state.value = value; state.settled = true; }, error => { state.error = error; state.settled = true; });
  return { state, done };
}
async function enable() {
  expect((await env.request('PUT', route('/enabled'), { enabled: true })).status).toBe(200);
}
async function telegram() {
  const saved = await env.request('PUT', route('/settings'), { settings: {
    telegram: { enabled: true, botToken: 'fixture-token', chatId: 'fixture-destination' },
  } });
  expect(saved.status).toBe(200);
  expect(saved.body.notification.telegram).toMatchObject({ enabled: true, configured: true, chatId: 'fixture-destination' });
  expect(JSON.stringify(saved.body)).not.toContain('fixture-token');
}
async function routine(patch: Partial<RoutineManifest> = {}) {
  const manifest: RoutineManifest = { schemaVersion: 1, kind: 'agent-cockpit.routine', id: 'fixture-radar', title: 'Fixture Radar',
    routineFile: 'routine.md', state: 'enabled', trigger: { type: 'manual' },
    harness: { cliProfileId: profile.id, model: 'native-model', effort: 'low' }, timeoutMinutes: 1,
    notification: { mode: 'workspaceDefault' }, ...patch };
  const directory = service.getRoutineDir(workspaceId, manifest.id);
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest));
  await fs.writeFile(path.join(directory, 'routine.md'), '# Synthetic Radar\nRead sources and write the fixture report.\n');
  return manifest;
}
async function readSource(file: string, native: ChatRuntimeFixture) {
  expect(path.resolve(file).startsWith(env.tmpDir + path.sep)).toBe(true);
  const content = await fs.readFile(file, 'utf8'); sourceReads.push({ path: file, content });
  native.update({ sessionUpdate: 'tool_call', toolCallId: `read-${sourceReads.length}`, kind: 'read', status: 'completed', title: 'Read fixture source' });
  return content;
}
function writingReply(finish?: (request: AntigravityRpcMessage, native: ChatRuntimeFixture) => void): Parameters<typeof chatRuntime>[1] {
  return { prompt: (request, native) => {
    void (async () => {
      const text = promptText(request), location = (label: string) => text.match(new RegExp(`^${label}: (.+)$`, 'm'))![1];
      await readSource(location('Routine file'), native);
      const output = location('Output folder'), temporary = location('Temporary folder'), state = location('Persistent state folder');
      for (const directory of [output, temporary, state]) expect(directory.startsWith(service.getRoutineDir(workspaceId, 'fixture-radar') + path.sep)).toBe(true);
      const cursor = path.join(state, 'cursor.json');
      const count = JSON.parse(await fs.readFile(cursor, 'utf8').catch(() => '{"count":0}')).count + 1;
      const report = path.join(output, 'report.txt');
      await fs.writeFile(report, 'SYNTHETIC_ROUTINE_OUTPUT');
      await fs.writeFile(path.join(temporary, 'scratch.txt'), 'SCRATCH');
      await fs.writeFile(cursor, JSON.stringify({ count }));
      await fs.writeFile(location('Notification file'), 'SYNTHETIC_ROUTINE_NOTIFY\n');
      native.update({ sessionUpdate: 'tool_call', toolCallId: 'fixture-edit', kind: 'edit', status: 'completed', title: 'Write fixture output',
        content: [{ type: 'diff', path: report, oldText: null, newText: 'SYNTHETIC_ROUTINE_OUTPUT' }] });
      written.resolve();
      if (finish) finish(request, native);
      else { native.text('SYNTHETIC_ROUTINE_DONE'); native.finish(request); }
    })().catch(error => native.fail(request, String(error)));
  } };
}
function assertProcessor(native: ChatRuntimeFixture, effort = 'low', promptCount = 1) {
  expect(native.runtime).toBeInstanceOf(AntigravityNativeRuntime);
  expect(native.requests.find(request => request.method === 'session/new')?.params).toMatchObject({ cwd: workspace, mcpServers: [] });
  expect(native.requests.some(request => ['session/load', 'session/resume'].includes(request.method || ''))).toBe(false);
  expect(native.config().find(option => option.id === 'model')?.currentValue).toBe('native-model');
  expect(native.config().find(option => option.id === 'thought_level')?.currentValue).toBe(effort);
  expect(prompts(native)).toHaveLength(promptCount); expect(native.stop).toHaveBeenCalledTimes(1);
  expect(native.runtime.isClosed).toBe(true);
}
async function assertFailed(native: ChatRuntimeFixture, promptCount = 1) {
  const failed = (await service.getRoutine(workspaceId, 'fixture-radar'))!.lastRun!;
  expect(failed).toMatchObject({ status: 'failed', errorMessage: expect.any(String) });
  expect(failed.finalPath).toBeUndefined(); expect(failed.notificationSentAt).toBeUndefined(); expect(notify).not.toHaveBeenCalled();
  await expect(fs.stat(path.join(path.dirname(failed.inputPath), 'final.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await fs.readFile(path.join(failed.outputDir, 'report.txt'), 'utf8')).toBe('SYNTHETIC_ROUTINE_OUTPUT');
  expect(await fs.readFile(path.join(path.dirname(failed.inputPath), 'notify.md'), 'utf8')).toContain('SYNTHETIC_ROUTINE_NOTIFY');
  expect(start).toHaveBeenCalledTimes(1); assertProcessor(native, 'low', promptCount);
}

beforeEach(async () => {
  fixtures = []; sourceReads = []; jobs = []; pending = new Set(); started = deferred(); written = deferred(); cleanupFailureExpected = false;
  resolver.mockReset().mockImplementation(async options => chatCandidate(options));
  helper.mockReset().mockResolvedValue({ path: '/synthetic/helper', identity: 'fixture', sha256: 'not-launchable' });
  env = await createChatRouterEnv({ configureDefaultCli: false });
  workspace = path.join(env.tmpDir, 'workspace'); await fs.mkdir(workspace);
  await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Preserve workspace instructions\n');
  profile = { id: 'antigravity-routines-fixture', name: 'Memory ACP Routine fixture', harness: 'antigravity',
    authMode: 'account', command: '/synthetic/agy', createdAt: '', updatedAt: '' };
  start = jest.fn(async (candidate, _signal, own) => {
    const native = chatRuntime(candidate, nextRuntime); fixtures.push(native); own(native.runtime); started.resolve(native); return native.runtime;
  });
  adapter = new AntigravityAdapter({ sessions: new AntigravitySessions(start), workingDir: workspace });
  env.backendRegistry.register(adapter);
  await env.chatService.saveSettings({ ...(await env.chatService.getSettings()), cliProfiles: [profile] });
  const conversation = await env.chatService.createConversation('Routine fixture', workspace, 'antigravity', 'native-model', 'low', profile.id);
  workspaceId = conversation.workspaceId; conversationId = conversation.id; now = new Date('2026-11-09T12:00:00.000Z');
  notify = jest.fn().mockResolvedValue(undefined);
  service = new RoutinesService({ chatService: env.chatService, backendRegistry: env.backendRegistry, now: () => now, notifier: { sendTelegram: notify } });
  const run = service.runRoutine.bind(service);
  service.runRoutine = (...args) => {
    const job = run(...args); jobs.push(job); pending.add(job);
    void job.finally(() => pending.delete(job)).catch(() => {}); return job;
  };
  // Never execute the helper's default-notifier Routine run/settings routes.
  env.app.use('/antigravity-routines-fixture', createRoutineRouter({ chatService: env.chatService, routinesService: service }));
  nextRuntime = writingReply();
});
afterEach(async () => {
  const shutdown = bounded(adapter.shutdown());
  if (cleanupFailureExpected) await expect(shutdown).rejects.toThrow(/cleanup failed/);
  else await shutdown;
  await bounded(Promise.allSettled(pending));
  expect(service.isRunning(workspaceId, 'fixture-radar')).toBe(false);
  await destroyChatRouterEnv(env); jest.restoreAllMocks();
});

describe('Antigravity Routines through production services/routes and memory ACP', () => {
  test('disabled passive reads remove stale instructions without scaffolding or native work', async () => {
    await fs.appendFile(path.join(workspace, 'AGENTS.md'), '\n<!-- AGENT_COCKPIT_ROUTINES_START -->\nstale\n<!-- AGENT_COCKPIT_ROUTINES_END -->\n');
    const listed = await env.request('GET', route()); expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({ enabled: false, routines: [] });
    expect((await env.request('GET', route('/settings'))).body.enabled).toBe(false);
    expect(await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8')).toBe('# Preserve workspace instructions\n');
    expect((await env.request('POST', route('/missing/run'), {})).status).toBe(403);
    expect((await env.request('POST', route('/proposals/validate'), { content: 'nothing' })).status).toBe(403);
    expect(await service.runRoutine(workspaceId, 'missing', { source: 'manual' })).toBeNull();
    expect(await new RoutinesScheduler({ service }).tick()).toBe(0);
    await expect(fs.stat(service.getRoutinesDir(workspaceId))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled(); expect(notify).not.toHaveBeenCalled();
  });

  test('actual chat reads the authoring contract, writes a proposal fixture, then validates/installs/revalidates current files', async () => {
    await enable();
    const markerPath = path.join(service.getRoutineDir(workspaceId, 'fixture-radar'), 'manifest.json');
    const marker = `<!-- AGENT_COCKPIT_ROUTINE_PROPOSAL:v1:${markerPath} -->`;
    nextRuntime = { prompt: (request, native) => {
      void (async () => {
        await readSource(service.getAuthoringPath(workspaceId), native);
        await routine({ state: 'proposed' });
        native.text('Synthetic proposal ready.\n' + marker); native.finish(request);
      })().catch(error => native.fail(request, String(error)));
    } };
    const ws = await env.connectWs(conversationId), reading = env.readWsEvents(ws, 10_000);
    try {
      expect((await env.request('POST', `/api/chat/conversations/${conversationId}/message`, { content: 'Create a synthetic Routine proposal; do not install it.' })).status).toBe(200);
      expect((await reading).filter(frame => frame.type === 'done')).toHaveLength(1);
    } finally { ws.close(); }
    const saved = (await env.chatService.getConversation(conversationId))!;
    const answer = saved.messages.filter(message => message.role === 'assistant').map(message => message.content).join('\n');
    expect(answer).toContain(marker); expect(sourceReads[0].content).toContain('proposed');
    expect(sourceReads[0].path).toBe(service.getAuthoringPath(workspaceId));
    const validated = await env.request('POST', route('/proposals/validate'), { content: answer });
    expect(validated.status).toBe(200); expect(validated.body.proposals).toHaveLength(1);
    expect(validated.body.proposals[0].manifest.state).toBe('proposed');
    expect((await env.request('POST', route('/fixture-radar/run'), {})).status).toBe(409);
    expect((await env.request('POST', route('/fixture-radar/install'), { state: 'disabled' })).status).toBe(200);
    expect((await env.request('POST', route('/proposals/validate'), { content: answer })).body.proposals[0].manifest.state).toBe('disabled');
    await fs.writeFile(markerPath, '{invalid fixture');
    expect((await env.request('POST', route('/proposals/validate'), { content: answer })).body.proposals).toEqual([]);
    expect(await service.validateProposalMarker(workspaceId, path.join(workspace, 'manifest.json'))).toBeNull();
    expect(await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8')).toContain(service.getAuthoringPath(workspaceId));
    expect(prompts(fixtures[0])).toHaveLength(1); expect(start).toHaveBeenCalledTimes(1); expect(notify).not.toHaveBeenCalled();
  });

  test.each(['low', 'high'] as const)('manifest profile/model/%s effort reaches runtime with real folders, history, explorer and stub outreach', async effort => {
    await enable();
    const selected = { ...profile, id: 'manifest-selected-profile' };
    await env.chatService.saveSettings({ ...(await env.chatService.getSettings()), cliProfiles: [profile, selected] });
    await routine({ state: 'disabled', harness: { cliProfileId: selected.id, model: 'native-model', effort } }); await telegram();
    const response = await env.request('POST', route('/fixture-radar/run'), {}); expect(response.status).toBe(200);
    await bounded(Promise.all(jobs)); const run = (await service.getRoutine(workspaceId, 'fixture-radar'))!.lastRun!;
    expect(run).toMatchObject({ status: 'completed', source: 'manual', notificationSentAt: now.toISOString() });
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ cwd: workspace, profile: expect.objectContaining({ id: selected.id }) }));
    assertProcessor(fixtures[0], effort);
    expect(await fs.readFile(run.finalPath!, 'utf8')).toBe('SYNTHETIC_ROUTINE_DONE\n');
    expect(await fs.readFile(path.join(run.outputDir, 'report.txt'), 'utf8')).toBe('SYNTHETIC_ROUTINE_OUTPUT');
    expect(await fs.readFile(path.join(run.tmpDir, 'scratch.txt'), 'utf8')).toBe('SCRATCH');
    expect(await fs.readFile(run.inputPath, 'utf8')).toContain('Persistent state folder: ' + service.getRoutinePersistentStateDir(workspaceId, 'fixture-radar'));
    expect(sourceReads[0]).toMatchObject({ path: path.join(service.getRoutineDir(workspaceId, 'fixture-radar'), 'routine.md'), content: expect.stringContaining('Synthetic Radar') });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ telegram: expect.objectContaining({ chatId: 'fixture-destination' }) }), 'SYNTHETIC_ROUTINE_NOTIFY');
    const restored = new RoutinesService({ chatService: env.chatService, backendRegistry: env.backendRegistry, notifier: { sendTelegram: notify } });
    expect((await restored.getRoutine(workspaceId, 'fixture-radar'))?.runs.map(item => item.runId)).toEqual([run.runId]);
    const tree = await env.request('GET', `/api/chat/workspaces/${workspaceId}/explorer/tree?scope=routine-output&routineId=fixture-radar&runId=${encodeURIComponent(run.runId)}`);
    expect(tree.status).toBe(200); expect(tree.body.entries.map((entry: { name: string }) => entry.name)).toContain('report.txt');
    expect(await fs.readFile(path.join(service.getRoutinePersistentStateDir(workspaceId, 'fixture-radar'), 'cursor.json'), 'utf8')).toBe('{"count":1}');
    await expect(fs.stat(path.join(workspace, '.agent-cockpit'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('scheduler honors interval, timezone windows, weekdays, proposed/disabled states and workspace opt-out', async () => {
    await enable();
    const trigger = { type: 'schedule' as const, intervalMinutes: 15, timezone: 'UTC', weekdaysOnly: true, windowStart: '08:00', windowEnd: '18:00' };
    await routine({ trigger }); await routine({ id: 'draft', state: 'proposed', trigger }); await routine({ id: 'disabled', state: 'disabled', trigger });
    const scheduler = new RoutinesScheduler({ service }); expect(await scheduler.tick()).toBe(1); await bounded(Promise.all(jobs));
    expect((await service.getRoutine(workspaceId, 'fixture-radar'))?.lastRun).toMatchObject({ source: 'scheduled', status: 'completed' });
    expect(await scheduler.tick()).toBe(0); now = new Date(now.getTime() + 16 * 60_000);
    expect(await scheduler.tick()).toBe(1); await bounded(Promise.all(jobs));
    expect(await fs.readFile(path.join(service.getRoutinePersistentStateDir(workspaceId, 'fixture-radar'), 'cursor.json'), 'utf8')).toBe('{"count":2}');
    now = new Date('2026-11-09T20:00:00.000Z'); expect(await scheduler.tick()).toBe(0);
    now = new Date('2026-11-14T12:00:00.000Z'); expect(await scheduler.tick()).toBe(0);
    expect((await service.getRoutine(workspaceId, 'draft'))?.lastRun).toBeUndefined();
    expect((await service.getRoutine(workspaceId, 'disabled'))?.lastRun).toBeUndefined();
    expect((await env.request('PUT', route('/enabled'), { enabled: false })).status).toBe(200);
    now = new Date('2026-11-16T12:00:00.000Z'); expect(await scheduler.tick()).toBe(0);
    expect(await service.listRoutines(workspaceId)).toEqual([]); expect(start).toHaveBeenCalledTimes(2);
    expect(await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8')).toBe('# Preserve workspace instructions\n');
    expect((await fs.stat(service.getRoutineDir(workspaceId, 'fixture-radar'))).isDirectory()).toBe(true);
  });

  test('an overlapping overdue tick reports zero new starts and never submits duplicate native work', async () => {
    await enable(); await routine({ trigger: { type: 'schedule', intervalMinutes: 1, timezone: 'UTC' } });
    nextRuntime = writingReply((_request, native) => native.tool());
    const scheduler = new RoutinesScheduler({ service }); expect(await scheduler.tick()).toBe(1);
    const first = jobs[0], result = outcome(first); await bounded(written.promise);
    const native = fixtures[0]; now = new Date(now.getTime() + 2 * 60_000);
    expect(await scheduler.tick()).toBe(0); expect(jobs).toHaveLength(1);
    expect(service.isRunning(workspaceId, 'fixture-radar')).toBe(true);
    expect(start).toHaveBeenCalledTimes(1); expect(prompts(native)).toHaveLength(1);
    await bounded(adapter.shutdown()); await bounded(result.done); expect(result.state.error).toBeInstanceOf(Error);
    expect((await service.getRoutine(workspaceId, 'fixture-radar'))?.runs).toHaveLength(1);
  });

  test.each(['native output', 'question', 'failed command', 'empty result', 'configuration'] as const)
  ('%s failure never retries or notifies, even with a fixture-written notify.md', async failure => {
    await enable(); await routine(); await telegram();
    nextRuntime = writingReply((request, native) => {
      if (failure === 'native output') { native.text('Our servers are experiencing high traffic right now, please try again in a minute. (UNAVAILABLE (code 503): No capacity available for model native-model on the server)'); native.finish(request); }
      if (failure === 'question') native.write(question());
      if (failure === 'failed command') native.update({ sessionUpdate: 'tool_call', toolCallId: 'failed-command', name: 'run_command', kind: 'execute', status: 'completed', title: 'Synthetic failed command', rawOutput: { exit_code: 1 } });
      if (failure === 'empty result') native.finish(request);
    });
    if (failure === 'configuration') nextRuntime = { ...nextRuntime, config: (request, native) => native.fail(request, 'Synthetic rejected config') };
    await expect(service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' })).rejects.toThrow(/processor/);
    if (failure === 'configuration') {
      const run = (await service.getRoutine(workspaceId, 'fixture-radar'))!.lastRun!;
      expect(run.status).toBe('failed'); expect(run.finalPath).toBeUndefined(); expect(notify).not.toHaveBeenCalled();
      expect(sourceReads).toEqual([]); expect(prompts(fixtures[0])).toHaveLength(0); expect(start).toHaveBeenCalledTimes(1);
      expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
    } else await assertFailed(fixtures[0]);
    expect(fixtures[0].replies.some(reply => JSON.stringify(reply.result).includes('"accept"'))).toBe(false);
  });

  test('missing explicit profile and unavailable model fail without falling back or submitting work', async () => {
    await enable(); await routine({ harness: { cliProfileId: 'missing-profile', model: 'native-model', effort: 'low' } });
    await expect(service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' })).rejects.toThrow(/profile/i);
    expect(start).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled();
    await service.updateRoutine(workspaceId, 'fixture-radar', { manifest: { harness: { cliProfileId: profile.id, model: 'missing-model', effort: 'low' } } });
    await expect(service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' })).rejects.toThrow(/processor/);
    expect(prompts(fixtures[0])).toHaveLength(0); expect(start).toHaveBeenCalledTimes(1); expect(notify).not.toHaveBeenCalled();
    expect((await service.getRoutine(workspaceId, 'fixture-radar'))?.lastRun?.status).toBe('failed');
  });

  test.each(['shutdown', 'timeout'] as const)('%s waits for native close before releasing the Routine lock and preserves partial files until a fresh explicit run', async action => {
    await enable(); await routine(); await telegram(); const gate = deferred();
    nextRuntime = { ...writingReply((_request, native) => native.tool()), closeGate: gate.promise };
    const original = setTimeout, deadline: { fire?: () => void } = {};
    const timer = jest.spyOn(global, 'setTimeout').mockImplementation(((handler: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      if (ms === 60_000) deadline.fire = () => handler(...args);
      return original(handler, ms, ...args);
    }) as typeof setTimeout);
    const result = outcome(service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' }));
    let shuttingDown: ReturnType<typeof outcome<void>> | undefined;
    try {
      await bounded(written.promise); const native = await bounded(started.promise);
      expect(deadline.fire).toBeDefined();
      if (action === 'shutdown') shuttingDown = outcome(adapter.shutdown()); else deadline.fire!();
      await bounded(native.cleanupStarted); await nextTick();
      expect(result.state.settled).toBe(false); expect(shuttingDown?.state.settled).not.toBe(true);
      expect(service.isRunning(workspaceId, 'fixture-radar')).toBe(true);
      expect((await service.getRoutine(workspaceId, 'fixture-radar'))?.lastRun?.status).toBe('running');
      expect((await env.request('POST', route('/fixture-radar/run'), {})).status).toBe(409);
      expect((await env.request('DELETE', route('/fixture-radar'))).status).toBe(409);
      expect(start).toHaveBeenCalledTimes(1); expect(notify).not.toHaveBeenCalled();
      gate.resolve(); await bounded(result.done); if (shuttingDown) await bounded(shuttingDown.done);
      expect(result.state.error).toEqual(expect.objectContaining({ message: expect.stringMatching(action === 'shutdown' ? /shutdown/ : /timed out/) }));
      expect(shuttingDown?.state.error).toBeUndefined(); await assertFailed(native);
      expect(service.isRunning(workspaceId, 'fixture-radar')).toBe(false);
      nextRuntime = writingReply(); now = new Date(now.getTime() + 1_000);
      expect((await service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' }))?.status).toBe('completed');
      expect(start).toHaveBeenCalledTimes(2); assertProcessor(fixtures[1]);
      expect(prompts(fixtures[1])).toHaveLength(1); expect(notify).toHaveBeenCalledTimes(1);
      expect(await fs.readFile(path.join(service.getRoutinePersistentStateDir(workspaceId, 'fixture-radar'), 'cursor.json'), 'utf8')).toBe('{"count":2}');
    } finally {
      gate.resolve(); await bounded(result.done); if (shuttingDown) await bounded(shuttingDown.done); timer.mockRestore();
    }
  });

  test('failed native cleanup returns BackendCleanupError, retains files and blocks new unique processor admissions', async () => {
    await enable(); await routine(); await telegram(); const gate = deferred();
    nextRuntime = { ...writingReply(), closeGate: gate.promise };
    const result = outcome(service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' }));
    const native = await bounded(started.promise); await bounded(native.cleanupStarted);
    cleanupFailureExpected = true; gate.reject(new Error('Private synthetic cleanup diagnostic')); await bounded(result.done);
    expect(result.state.error).toBeInstanceOf(BackendCleanupError); await assertFailed(native);
    const resolved = resolver.mock.calls.length;
    await routine({ id: 'other-routine' });
    await expect(service.runRoutine(workspaceId, 'other-routine', { source: 'manual' })).rejects.toThrow(/admission is closed/);
    await expect(service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' })).rejects.toThrow(/admission is closed/);
    expect(resolver).toHaveBeenCalledTimes(resolved); expect(start).toHaveBeenCalledTimes(1); expect(notify).not.toHaveBeenCalled();
    expect((await service.getRoutine(workspaceId, 'other-routine'))?.lastRun?.status).toBe('failed');
  });

  test('successful native output cannot finalize history or notify before its cleanup drains', async () => {
    await enable(); await routine(); await telegram(); const gate = deferred();
    nextRuntime = { ...writingReply(), closeGate: gate.promise };
    const result = outcome(service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' }));
    try {
      const native = await bounded(started.promise); await bounded(native.cleanupStarted); await nextTick();
      expect(result.state.settled).toBe(false); expect(notify).not.toHaveBeenCalled();
      expect(service.isRunning(workspaceId, 'fixture-radar')).toBe(true);
      const running = (await service.getRoutine(workspaceId, 'fixture-radar'))!.lastRun!;
      expect(running.status).toBe('running'); expect(running.finalPath).toBeUndefined();
      await expect(fs.stat(path.join(path.dirname(running.inputPath), 'final.md'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect((await env.request('POST', route('/fixture-radar/run'), {})).status).toBe(409);
      gate.resolve(); await bounded(result.done);
      expect(result.state.error).toBeUndefined(); expect(result.state.value?.status).toBe('completed');
      expect(notify).toHaveBeenCalledTimes(1); expect(service.isRunning(workspaceId, 'fixture-radar')).toBe(false);
      expect(start).toHaveBeenCalledTimes(1); assertProcessor(native);
    } finally { gate.resolve(); await bounded(result.done); }
  });

  test('deadline expiring during buffered-success cleanup withholds final output and outreach', async () => {
    await enable(); await routine(); await telegram(); const gate = deferred();
    nextRuntime = { ...writingReply(), closeGate: gate.promise };
    const original = setTimeout, deadline: { fire?: () => void } = {};
    const timer = jest.spyOn(global, 'setTimeout').mockImplementation(((handler: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      if (ms === 60_000) deadline.fire = () => handler(...args);
      return original(handler, ms, ...args);
    }) as typeof setTimeout);
    const result = outcome(service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' }));
    try {
      const native = await bounded(started.promise); await bounded(native.cleanupStarted);
      expect(deadline.fire).toBeDefined(); deadline.fire!(); await nextTick();
      expect(result.state.settled).toBe(false); expect(service.isRunning(workspaceId, 'fixture-radar')).toBe(true);
      expect(notify).not.toHaveBeenCalled(); gate.resolve(); await bounded(result.done);
      expect(result.state.error).toEqual(expect.objectContaining({ message: expect.stringMatching(/timed out/) }));
      await assertFailed(native); expect(service.isRunning(workspaceId, 'fixture-radar')).toBe(false);
    } finally { gate.resolve(); await bounded(result.done); timer.mockRestore(); }
  });

  test('notification off, workspace delivery off and stub delivery failure never rerun successful work', async () => {
    await enable(); await routine({ notification: { mode: 'off' } }); await telegram();
    await service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' }); expect(notify).not.toHaveBeenCalled();
    await service.updateRoutine(workspaceId, 'fixture-radar', { manifest: { notification: { mode: 'workspaceDefault' } } });
    await env.request('PUT', route('/settings'), { settings: { telegram: { enabled: false } } });
    now = new Date(now.getTime() + 1_000); await service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' });
    expect(notify).not.toHaveBeenCalled(); await telegram(); notify.mockRejectedValue(new Error('Synthetic delivery unavailable'));
    now = new Date(now.getTime() + 1_000); const run = await service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' });
    expect(run).toMatchObject({ status: 'completed', notificationError: 'Synthetic delivery unavailable' });
    expect(run?.notificationSentAt).toBeUndefined(); expect(notify).toHaveBeenCalledTimes(1); expect(start).toHaveBeenCalledTimes(3);
    expect(fixtures.map(native => prompts(native).length)).toEqual([1, 1, 1]);
  });

  test('successful retention prunes expired output but preserves persistent state and the 50-record history cap', async () => {
    now = new Date(); await enable(); await routine({ outputRetentionDays: 1 });
    const directory = service.getRoutineDir(workspaceId, 'fixture-radar'), expired = path.join(directory, 'runs/expired');
    await fs.mkdir(expired, { recursive: true }); await fs.writeFile(path.join(expired, 'report.txt'), 'OLD');
    const old = new Date(now.getTime() - 2 * 24 * 60 * 60_000); await fs.utimes(expired, old, old);
    await fs.writeFile(path.join(directory, 'state.json'), JSON.stringify({ version: 1, runs: Array.from({ length: 50 }, (_unused, index) => ({
      runId: `old-${index}`, routineId: 'fixture-radar', source: 'manual', status: 'completed', startedAt: old.toISOString(), inputPath: '', outputDir: '', tmpDir: '',
    })) }));
    const run = (await service.runRoutine(workspaceId, 'fixture-radar', { source: 'manual' }))!;
    await expect(fs.stat(expired)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await fs.stat(run.outputDir)).isDirectory()).toBe(true);
    const saved = await service.getRoutine(workspaceId, 'fixture-radar'); expect(saved?.runs).toHaveLength(50); expect(saved?.runs[0].runId).toBe(run.runId);
    expect(await fs.readFile(path.join(service.getRoutinePersistentStateDir(workspaceId, 'fixture-radar'), 'cursor.json'), 'utf8')).toBe('{"count":1}');
  });
});
