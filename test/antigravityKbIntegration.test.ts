jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'), resolveAntigravityChatRuntime: jest.fn(),
}));

import fs from 'fs/promises';
import path from 'path';
import type { AntigravityRpcMessage, AntigravityRuntimeFactory, CliProfile, Settings } from '../src/types';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { AntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { KbIngestionService } from '../src/services/knowledgeBase/ingestion';
import { KbDigestionService } from '../src/services/knowledgeBase/digest';
import { KbDreamService } from '../src/services/knowledgeBase/dream';
import { createKbSearchMcpServer } from '../src/services/kbSearchMcp';
import { WorkspaceTaskQueueRegistry } from '../src/services/knowledgeBase/workspaceTaskQueue';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';
import { chatCandidate, chatRuntime, deferred, nextTick, permission, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

// Deterministic production adapter/services over memory ACP pipes and real SQLite/files.
// No installed CLI, hosted inference, Ollama, embedding quality or native acceptance is claimed.
let env: ChatRouterEnv;
let adapter: AntigravityAdapter;
let ingestion: KbIngestionService;
let digestion: KbDigestionService;
let dreaming: KbDreamService;
let workspaceId: string;
let profile: CliProfile;
let fixtures: ChatRuntimeFixture[];
let start: jest.MockedFunction<AntigravityRuntimeFactory>;
let nextRuntime: Parameters<typeof chatRuntime>[1];
const resolver = jest.mocked(resolveAntigravityChatRuntime);
const prompts = (native: ChatRuntimeFixture) => native.requests.filter(request => request.method === 'session/prompt');
const promptText = (request: AntigravityRpcMessage) => (request.params!.prompt as Array<{ text: string }>)[0].text;
const entry = (slug: string) => `---\ntitle: ${slug}\nslug: ${slug}\nsummary: Knowledge about ${slug}.\ntags: [guide]\n---\nSubstantive source knowledge about ${slug}.`;
const answer = (text: string): Parameters<typeof chatRuntime>[1] => ({ prompt: (request, native) => { native.text(text); native.finish(request); } });
const db = () => env.chatService.getKbDb(workspaceId)!;

async function bounded<Value>(pending: Promise<Value>): Promise<Value> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([pending, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Memory ACP fixture did not reach its checkpoint within 2 seconds')), 2_000);
    })]);
  } finally { clearTimeout(timer); }
}
async function waitForFixture(ordinal: number): Promise<ChatRuntimeFixture> {
  for (let index = 0; index < 200; index++) {
    if (fixtures[ordinal]) return fixtures[ordinal];
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Memory ACP fixture did not start within 1 second');
}
async function configure(patch: Partial<NonNullable<Settings['knowledgeBase']>>) {
  const settings = await env.chatService.getSettings();
  await env.chatService.saveSettings({ ...settings, knowledgeBase: { ...settings.knowledgeBase, ...patch } });
}
async function upload(filename = 'guide.txt', content = 'Text-only source knowledge for the integration fixture.') {
  const result = await ingestion.enqueueUpload(workspaceId, { filename, buffer: Buffer.from(content), mimeType: 'text/plain' });
  await bounded(ingestion.waitForIdle(workspaceId));
  return result;
}
async function seed() {
  const uploaded = await upload();
  const result = await bounded(digestion.enqueueDigest(workspaceId, uploaded.entry.rawId));
  expect(result.error).toBeUndefined(); expect(result.entryIds).toHaveLength(1);
  return { rawId: uploaded.entry.rawId, entryIds: result.entryIds };
}
async function entryFiles(entryIds: string[]) {
  return Promise.all(entryIds.map(id => fs.readFile(path.join(env.chatService.getKbEntriesDir(workspaceId), id, 'entry.md'), 'utf8')));
}
function assertProcessor(native: ChatRuntimeFixture) {
  expect(native.runtime).toBeInstanceOf(AntigravityNativeRuntime);
  expect(native.requests.filter(request => request.method === 'session/new')).toHaveLength(1);
  expect(native.requests.some(request => ['session/load', 'session/resume'].includes(request.method || ''))).toBe(false);
  expect(native.config().find(option => option.id === 'model')?.currentValue).toBe('native-model');
  expect(native.config().find(option => option.id === 'thought_level')?.currentValue).toBe('low');
  expect(native.stop).toHaveBeenCalledTimes(1); expect(native.runtime.isClosed).toBe(true);
}

beforeEach(async () => {
  fixtures = []; nextRuntime = answer(entry('original'));
  resolver.mockReset().mockImplementation(async options => chatCandidate(options));
  env = await createChatRouterEnv({ configureDefaultCli: false });
  profile = { id: 'antigravity-kb-fixture', name: 'Memory transport KB processor', harness: 'antigravity',
    authMode: 'account', command: '/synthetic/agy', createdAt: '', updatedAt: '' };
  start = jest.fn(async (candidate, _signal, own) => {
    const native = chatRuntime(candidate, nextRuntime);
    fixtures.push(native);
    own(native.runtime);
    if (nextRuntime?.nativeImage) await native.runtime.initialize();
    return native.runtime;
  });
  adapter = new AntigravityAdapter({ sessions: new AntigravitySessions(start), workingDir: env.tmpDir });
  env.backendRegistry.register(adapter);
  const settings = await env.chatService.getSettings();
  await env.chatService.saveSettings({ ...settings, cliProfiles: [profile], knowledgeBase: {
    ingestionCliProfileId: profile.id, ingestionCliModel: 'native-model', ingestionCliEffort: 'low',
    digestionCliProfileId: profile.id, digestionCliModel: 'native-model', digestionCliEffort: 'low',
    dreamingCliProfileId: profile.id, dreamingCliModel: 'native-model', dreamingCliEffort: 'low', cliConcurrency: 1,
  } });
  workspaceId = (await env.chatService.createConversation('KB seed', env.tmpDir, 'antigravity', 'native-model', 'low', profile.id)).workspaceId;
  await env.chatService.setWorkspaceKbEnabled(workspaceId, true);
  const queueRegistry = new WorkspaceTaskQueueRegistry();
  ingestion = new KbIngestionService({ chatService: env.chatService, backendRegistry: env.backendRegistry, queueRegistry });
  digestion = new KbDigestionService({ chatService: env.chatService, backendRegistry: env.backendRegistry, queueRegistry });
  dreaming = new KbDreamService({ chatService: env.chatService, backendRegistry: env.backendRegistry,
    kbSearchMcp: createKbSearchMcpServer({ chatService: env.chatService, kbIngestion: ingestion }) });
});
afterEach(async () => {
  await bounded(adapter.shutdown());
  await env.chatService.closeKbVectorStores(); env.chatService.closeKbDatabases();
  await destroyChatRouterEnv(env); jest.restoreAllMocks();
});

describe('Antigravity text KB ingestion and digestion through production services', () => {
  test('converts text on disk, records raw/document structure, and deduplicates without processor prompts', async () => {
    const content = 'Persist this exact text without artificial-intelligence conversion.';
    const first = await upload('guide.txt', content);
    const convertedDir = path.join(env.chatService.getKbConvertedDir(workspaceId), first.entry.rawId);
    const metaBytes = await fs.readFile(path.join(convertedDir, 'meta.json'), 'utf8');
    expect(JSON.parse(metaBytes)).toMatchObject({ rawId: first.entry.rawId, handler: 'passthrough/text' });
    expect(await fs.readFile(path.join(convertedDir, 'text.md'), 'utf8')).toContain(content);
    expect(await fs.readFile(path.join(env.chatService.getKbRawDir(workspaceId), `${first.entry.rawId}.txt`), 'utf8')).toBe(content);
    expect(db().getRawById(first.entry.rawId)?.status).toBe('ingested');
    expect(db().getDocument(first.entry.rawId)).toMatchObject({ rawId: first.entry.rawId, docName: 'guide.txt',
      unitType: 'section', unitCount: 1, structureStatus: 'ready' });
    expect(db().listDocumentNodes(first.entry.rawId).map(node => node.title)).toEqual(['guide.txt']);
    const reused = await upload('copy.txt', content);
    expect(reused.deduped).toBe(true); expect(reused.entry.rawId).toBe(first.entry.rawId);
    expect(db().listLocations(first.entry.rawId)).toHaveLength(2);
    expect(await fs.readFile(path.join(convertedDir, 'meta.json'), 'utf8')).toBe(metaBytes);
    // Ingestion discovers profile metadata even for text; dedup reuses that catalog.
    expect(start).toHaveBeenCalledTimes(1); expect(resolver).toHaveBeenCalledTimes(1);
    expect(prompts(fixtures[0])).toEqual([]); expect(fixtures[0].runtime.isClosed).toBe(true);
  });

  test('digests frontmatter into actual entry files and SQLite with the configured named model and effort', async () => {
    const seeded = await seed();
    expect(db().getRawById(seeded.rawId)?.status).toBe('digested');
    expect(db().listEntries({ rawId: seeded.rawId })).toEqual([expect.objectContaining({ slug: 'original', tags: ['guide'] })]);
    expect((await entryFiles(seeded.entryIds))[0]).toContain('Substantive source knowledge about original.');
    expect(db().listNeedsSynthesisEntryIds()).toEqual(seeded.entryIds);
    expect(prompts(fixtures[0])).toEqual([]);
    expect(prompts(fixtures[1])).toHaveLength(1); assertProcessor(fixtures[1]);
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ profile: expect.objectContaining({ id: profile.id }),
      cwd: env.chatService.getKbKnowledgeDir(workspaceId) }));
  });

  test.each(['new entry', 'NO_ADDITIONAL_ENTRIES'])('gleaning accepts %s in one owned two-prompt session', async glean => {
    await configure({ kbGleaningEnabled: true });
    nextRuntime = { prompt: (request, native) => {
      const second = prompts(native).length === 2;
      native.text(second ? glean === 'new entry' ? entry('additional') : glean : entry('base'));
      native.finish(request);
    } };
    const uploaded = await upload();
    const result = await bounded(digestion.enqueueDigest(workspaceId, uploaded.entry.rawId));
    expect(result.error).toBeUndefined();
    expect(db().listEntries({ rawId: uploaded.entry.rawId }).map(row => row.slug).sort())
      .toEqual(glean === 'new entry' ? ['additional', 'base'] : ['base']);
    expect(start).toHaveBeenCalledTimes(2); expect(prompts(fixtures[0])).toEqual([]);
    expect(prompts(fixtures[1])).toHaveLength(2);
    expect(promptText(prompts(fixtures[1])[1])).toContain('return exactly NO_ADDITIONAL_ENTRIES');
    expect(promptText(prompts(fixtures[1])[1])).not.toContain('Text-only source knowledge');
    assertProcessor(fixtures[1]);
  });

  const failures = ['unknown question', 'failed completed command', 'empty output', 'malformed prose', 'native error'] as const;
  test.each(failures.flatMap(failure => [1, 2].map(turn => [failure, turn] as const)))
  ('%s on turn %i fails once, preserves previous entries/files and commits no partial replacements', async (failure, failingTurn) => {
    const seeded = await seed(), before = await entryFiles(seeded.entryIds), previous = fixtures.length;
    await configure({ kbGleaningEnabled: failingTurn === 2 });
    nextRuntime = { prompt: (request, native) => {
      if (prompts(native).length < failingTurn) { native.text(entry('replacement')); native.finish(request); return; }
      if (failure === 'unknown question') { native.write(question()); return; }
      if (failure === 'native error') { native.fail(request, 'private native failure'); return; }
      if (failure === 'failed completed command') {
        const decision = permission(), call = decision.params!.toolCall as Record<string, unknown>;
        native.observed.once('reply', () => queueMicrotask(() => {
          native.update({ sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, status: 'completed', rawOutput: { exit_code: 7 } });
          native.text(entry('replacement')); native.finish(request);
        }));
        native.update(call); native.write(decision); return;
      }
      if (failure === 'malformed prose') native.text('This is prose, not structured KB entries.');
      native.finish(request);
    } };
    const failed = await bounded(digestion.enqueueDigest(workspaceId, seeded.rawId));
    expect(failed.error).toBeDefined(); expect(failed.entryIds).toEqual([]);
    expect(db().getRawById(seeded.rawId)?.status).toBe('failed');
    expect(db().listEntryIdsByRawId(seeded.rawId)).toEqual(seeded.entryIds);
    expect(await entryFiles(seeded.entryIds)).toEqual(before);
    expect(fixtures).toHaveLength(previous + 1); expect(prompts(fixtures[previous])).toHaveLength(failingTurn);
    if (failure === 'malformed prose') expect(failed.error?.class).toBe('malformed_output');
    if (failure === 'unknown question') expect(fixtures[previous].replies.some(reply => JSON.stringify(reply.result).includes('"accept"'))).toBe(false);
    if (failure === 'failed completed command') expect(fixtures[previous].replies).toEqual([
      expect.objectContaining({ result: { outcome: { outcome: 'selected', optionId: 'allow' } } }),
    ]);
    expect(await fs.readdir(env.chatService.getKbEntriesDir(workspaceId))).not.toContain('replacement');
    assertProcessor(fixtures[previous]);
  });

  test('active adapter shutdown waits for native cleanup before settling digest, then permits only a fresh explicit job', async () => {
    const seeded = await seed(), before = await entryFiles(seeded.entryIds), gate = deferred(), ordinal = fixtures.length;
    nextRuntime = { closeGate: gate.promise, prompt: (_request, native) => { native.text(entry('uncommitted')); native.tool(); } };
    const pending = digestion.enqueueDigest(workspaceId, seeded.rawId);
    let settled = false; void pending.then(() => { settled = true; });
    const native = await waitForFixture(ordinal); await bounded(native.waitForRequest('session/prompt'));
    const shutdown = adapter.shutdown();
    try {
      await bounded(native.cleanupStarted); await nextTick();
      expect(settled).toBe(false); expect(prompts(native)).toHaveLength(1);
      expect(await entryFiles(seeded.entryIds)).toEqual(before);
      gate.resolve(); await bounded(shutdown);
      const failed = await bounded(pending);
      expect(failed.error).toBeDefined(); expect(failed.entryIds).toEqual([]);
      expect(db().getRawById(seeded.rawId)?.status).toBe('failed');
      expect(db().listEntryIdsByRawId(seeded.rawId)).toEqual(seeded.entryIds);
      expect(await entryFiles(seeded.entryIds)).toEqual(before); assertProcessor(native);
      nextRuntime = answer(entry('fresh'));
      const fresh = await bounded(digestion.enqueueDigest(workspaceId, seeded.rawId));
      expect(fresh.error).toBeUndefined(); expect(db().listEntries({ rawId: seeded.rawId }).map(row => row.slug)).toEqual(['fresh']);
      expect(fixtures).toHaveLength(ordinal + 2); expect(prompts(fixtures[ordinal + 1])).toHaveLength(1);
      expect(JSON.stringify(fixtures[ordinal + 1].requests)).not.toContain('uncommitted');
      assertProcessor(fixtures[ordinal + 1]);
    } finally { gate.resolve(); await bounded(shutdown); await bounded(pending); }
  });
});

function synthesisReply(request: AntigravityRpcMessage, native: ChatRuntimeFixture) {
  const text = promptText(request);
  if (text.startsWith('You are a knowledge analyst reflecting')) {
    native.text(JSON.stringify({ reflections: [] })); native.finish(request); return;
  }
  expect(text).toContain('You are creating new topics');
  const section = text.split('## Entries\n')[1].split('\n## Instructions')[0];
  const entryIds = section.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2, line.indexOf(':')));
  expect(entryIds.length).toBeGreaterThan(0);
  expect(entryIds.every(id => db().getEntry(id))).toBe(true);
  native.text(JSON.stringify({ operations: [
    { op: 'create_topic', topic_id: 'guide-topic', title: 'Guide Topic', summary: 'Source knowledge.', content: 'Integrated guide knowledge.' },
    { op: 'create_topic', topic_id: 'practice-topic', title: 'Practice Topic', summary: 'Related practice.', content: 'Integrated practice knowledge.' },
    { op: 'assign_entries', topic_id: 'guide-topic', entry_ids: entryIds },
    { op: 'assign_entries', topic_id: 'practice-topic', entry_ids: entryIds },
    { op: 'add_connection', source_topic: 'guide-topic', target_topic: 'practice-topic', relationship: 'informs',
      confidence: 'inferred', evidence: 'Both topics draw on the guide entry.' },
  ] }));
  native.finish(request);
}

describe('Antigravity KB dreaming through production parsing and persistence', () => {
  test('persists snakecase operations, memberships, connections, markdown and run history; validates profiles before destructive Re-Dream', async () => {
    const seeded = await seed(), ordinal = fixtures.length;
    nextRuntime = { prompt: synthesisReply };
    const result = await bounded(dreaming.dream(workspaceId));
    expect(result).toMatchObject({ processedEntries: 1, skippedBatches: 0, errors: [] });
    expect(db().listNeedsSynthesisEntryIds()).toEqual([]);
    expect(db().listTopicEntryIds('guide-topic')).toEqual(seeded.entryIds);
    expect(db().listAllConnections()).toEqual([expect.objectContaining({ sourceTopic: 'guide-topic', targetTopic: 'practice-topic', relationship: 'informs' })]);
    const synthesisDir = env.chatService.getKbSynthesisDir(workspaceId);
    const topicBytes = await fs.readFile(path.join(synthesisDir, 'topics/guide-topic.md'), 'utf8');
    expect(topicBytes).toContain('Integrated guide knowledge.'); expect(topicBytes).toContain('Practice Topic');
    expect(await fs.readFile(path.join(synthesisDir, 'connections.md'), 'utf8')).toContain('informs');
    expect(await fs.readFile(path.join(synthesisDir, 'index.md'), 'utf8')).toContain('Guide Topic');
    expect(db().listSynthesisRuns()[0]).toMatchObject({ mode: 'incremental', status: 'completed', errorMessage: null });
    fixtures.slice(ordinal).forEach(assertProcessor);
    expect(fixtures.slice(ordinal).map(native => prompts(native).length)).toEqual([1, 1]);
    const graph = db().listTopics(), connections = db().listAllConnections(), count = fixtures.length, resolutions = resolver.mock.calls.length;
    await configure({ dreamingCliProfileId: 'missing-explicit-profile' });
    const invalid = await bounded(dreaming.redream(workspaceId));
    expect(invalid.errors.length).toBeGreaterThan(0); expect(invalid.processedEntries).toBe(0);
    expect(fixtures).toHaveLength(count); expect(resolver).toHaveBeenCalledTimes(resolutions);
    expect(db().listTopics()).toEqual(graph); expect(db().listAllConnections()).toEqual(connections);
    expect(await fs.readFile(path.join(synthesisDir, 'topics/guide-topic.md'), 'utf8')).toBe(topicBytes);
    await configure({ dreamingCliProfileId: profile.id });
    const rebuilt = await bounded(dreaming.redream(workspaceId));
    expect(rebuilt).toMatchObject({ mode: 'full-rebuild', processedEntries: 1, errors: [] });
    expect(db().listTopicEntryIds('guide-topic')).toEqual(seeded.entryIds);
    expect(db().listSynthesisRuns().some(run => run.mode === 'redream' && run.status === 'completed' && !run.errorMessage)).toBe(true);
    fixtures.slice(count).forEach(assertProcessor);
  });

  test.each(['malformed prose', '{"wrong_shape":[]}', '{"operations":[{"op":"unsupported"}]}', '{"operations":[]}'])
  ('unusable synthesis %s does not retry or clear pending entries; explicit valid Re-Dream succeeds', async output => {
    const seeded = await seed(), ordinal = fixtures.length;
    nextRuntime = answer(output);
    const failed = await bounded(dreaming.dream(workspaceId));
    expect(failed).toMatchObject({ processedEntries: 0, skippedBatches: 1 }); expect(failed.errors.length).toBeGreaterThan(0);
    expect(db().listNeedsSynthesisEntryIds()).toEqual(seeded.entryIds); expect(db().listTopics()).toEqual([]);
    expect(fixtures).toHaveLength(ordinal + 1); expect(prompts(fixtures[ordinal])).toHaveLength(1); assertProcessor(fixtures[ordinal]);
    // Batch failures are recorded as completed runs with error text, not invented outer-failure status.
    expect(db().listSynthesisRuns()[0]).toMatchObject({ status: 'completed', errorMessage: expect.any(String) });
    nextRuntime = { prompt: synthesisReply };
    expect(await bounded(dreaming.redream(workspaceId))).toMatchObject({ processedEntries: 1, skippedBatches: 0, errors: [] });
    expect(db().listNeedsSynthesisEntryIds()).toEqual([]); expect(db().listTopicEntryIds('guide-topic')).toEqual(seeded.entryIds);
  });

  test('partially valid operations apply once and retain per-item warnings in the persisted run', async () => {
    const seeded = await seed(), ordinal = fixtures.length;
    nextRuntime = answer(JSON.stringify({ operations: [
      { op: 'create_topic', topic_id: 'partial-topic', title: 'Partial Topic', summary: 'Valid part.', content: 'Valid persisted knowledge.' },
      { op: 'assign_entries', topic_id: 'partial-topic', entry_ids: seeded.entryIds },
      { op: 'unsupported' },
    ] }));
    const result = await bounded(dreaming.dream(workspaceId));
    expect(result.processedEntries).toBe(1); expect(result.skippedBatches).toBe(0); expect(result.errors.length).toBeGreaterThan(0);
    expect(db().listTopicEntryIds('partial-topic')).toEqual(seeded.entryIds); expect(db().listNeedsSynthesisEntryIds()).toEqual([]);
    expect(db().listSynthesisRuns()[0]).toMatchObject({ status: 'completed', errorMessage: expect.any(String) });
    expect(fixtures).toHaveLength(ordinal + 1); expect(prompts(fixtures[ordinal])).toHaveLength(1); assertProcessor(fixtures[ordinal]);
  });

  test('converts JPEG uploads via .ai.png sibling using default verified gemini-4-hydrogen model when ingestionCliModel is omitted', async () => {
    const { createCanvas } = require('@napi-rs/canvas') as typeof import('@napi-rs/canvas');
    const canvas = createCanvas(600, 200);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 600, 200);
    ctx.fillStyle = 'black'; ctx.font = '32px sans-serif'; ctx.fillText('VISUAL_KB_HYDROGEN', 20, 100);
    const jpegBuffer = canvas.toBuffer('image/jpeg');

    await configure({ ingestionCliModel: undefined, ingestionCliEffort: 'low' });
    nextRuntime = {
      catalog: [
        { id: 'model', type: 'select', currentValue: 'gemini-4-hydrogen', options: [{ value: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' }] },
        { id: 'thought_level', type: 'select', currentValue: 'high', options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] },
        { id: 'mode', type: 'select', currentValue: 'default', options: [{ value: 'default', name: 'Default' }] },
      ],
      nativeImage: true,
      prompt: (request, native) => {
        const blocks = request.params?.prompt as Array<Record<string, unknown>>;
        if (blocks.length === 2 && blocks[1].type === 'image') {
          native.text('# Visual Hydrogen Diagram\n\nTranscribed: VISUAL_KB_HYDROGEN.');
        } else {
          native.text(entry('visual-hydrogen'));
        }
        native.finish(request);
      },
    };

    const uploaded = await ingestion.enqueueUpload(workspaceId, {
      filename: 'diagram.jpg',
      buffer: jpegBuffer,
      mimeType: 'image/jpeg',
    });
    await bounded(ingestion.waitForIdle(workspaceId));
    expect(db().getRawById(uploaded.entry.rawId)?.status).toBe('ingested');

    const convertedDir = path.join(env.chatService.getKbConvertedDir(workspaceId), uploaded.entry.rawId);
    const convertedMd = await fs.readFile(path.join(convertedDir, 'text.md'), 'utf8');
    expect(convertedMd).toContain('VISUAL_KB_HYDROGEN');
    const origBytes = await fs.readFile(path.join(convertedDir, 'media', 'diagram.jpg'));
    expect(origBytes.equals(jpegBuffer)).toBe(true);
  });
});
