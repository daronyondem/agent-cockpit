jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'), resolveAntigravityChatRuntime: jest.fn(),
}));
jest.mock('../src/services/backends/antigravityNativeHelper', () => ({
  ...jest.requireActual('../src/services/backends/antigravityNativeHelper'), resolveAntigravityNativeHelper: jest.fn(),
}));

import fs from 'fs/promises';
import path from 'path';
import { createCanvas } from '@napi-rs/canvas';
import type { AntigravityRpcMessage, AntigravityRuntimeFactory, CliProfile } from '../src/types';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { KbIngestionService } from '../src/services/knowledgeBase/ingestion';
import { WorkspaceTaskQueueRegistry } from '../src/services/knowledgeBase/workspaceTaskQueue';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';
import { chatCandidate, chatRuntime, deferred, nextTick, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

// Production adapter, HTTP/WS, conversion handlers and storage; only native ACP replies are synthetic.
const model = 'gemini-3.8-flash';
const markdown = '# Synthetic image\n\n| Label | Value |\n|---|---|\n| Square | 42 |';
let env: ChatRouterEnv;
let adapter: AntigravityAdapter;
let profile: CliProfile;
let fixtures: ChatRuntimeFixture[];
let start: jest.MockedFunction<AntigravityRuntimeFactory>;
let nativeImage: boolean;
let catalogModel: string;
let processorOptions: Parameters<typeof chatRuntime>[1];
let png: Buffer;
const resolver = jest.mocked(resolveAntigravityChatRuntime);
const helper = jest.mocked(resolveAntigravityNativeHelper);
const prompts = () => fixtures.flatMap(native => native.requests.filter(request => request.method === 'session/prompt'));
const blocks = (request: AntigravityRpcMessage) => request.params!.prompt as Array<{ type: string; text?: string; mimeType?: string; data?: string }>;

beforeEach(async () => {
  fixtures = []; nativeImage = true; catalogModel = model;
  processorOptions = { prompt: (request, native) => { native.text(markdown); native.finish(request); } };
  png = createCanvas(32, 24).toBuffer('image/png');
  resolver.mockReset().mockImplementation(async options => chatCandidate(options));
  helper.mockReset().mockResolvedValue({ path: '/synthetic/helper', identity: 'fixture', sha256: 'not-launchable' });
  env = await createChatRouterEnv({ configureDefaultCli: false });
  profile = { id: 'antigravity-media-fixture', name: 'Synthetic media runtime', harness: 'antigravity',
    authMode: 'account', command: '/synthetic/agy', createdAt: '', updatedAt: '' };
  start = jest.fn(async (candidate, _signal, own) => {
    const isProcessor = String(JSON.parse(candidate.fingerprint)[2]).startsWith('antigravity-processor:');
    const native = chatRuntime(candidate, { model: catalogModel, nativeImage, ...(isProcessor ? processorOptions : {}) });
    fixtures.push(native); own(native.runtime); await native.runtime.initialize(); return native.runtime;
  });
  adapter = new AntigravityAdapter({ sessions: new AntigravitySessions(start), workingDir: env.tmpDir });
  env.backendRegistry.register(adapter);
  const settings = await env.chatService.getSettings();
  await env.chatService.saveSettings({ ...settings, cliProfiles: [profile], knowledgeBase: {
    ingestionCliProfileId: profile.id, ingestionCliModel: model, ingestionCliEffort: 'low',
  } });
});
afterEach(async () => {
  await adapter.shutdown().catch(() => {});
  await env.chatService.closeKbVectorStores(); env.chatService.closeKbDatabases();
  await destroyChatRouterEnv(env);
});

const conversation = (selected = model) => env.chatService.createConversation('Media fixture', env.tmpDir, 'antigravity', selected, 'low', profile.id);
async function upload(id: string, name = 'image.png', bytes = png, mime = 'image/png') {
  const response = await env.multipartRequest('POST', `/api/chat/conversations/${id}/upload`, 'files', name, mime, bytes);
  expect(response.status).toBe(200); return response.body.files[0] as { name: string; path: string; kind: 'image'; size: number };
}
async function send(id: string, content: string, attachments?: Array<{ name: string }>) {
  env.wsFns.clearBuffer(id);
  const ws = await env.connectWs(id), reading = env.readWsEvents(ws, 5_000);
  expect((await env.request('POST', `/api/chat/conversations/${id}/message`, { content, attachments })).status).toBe(200);
  const events = await reading;
  expect(events.filter(event => event.type === 'done')).toHaveLength(1); return events;
}
function assertImage(request: AntigravityRpcMessage, bytes = png) {
  const images = blocks(request).filter(block => block.type === 'image');
  expect(images).toEqual([{ type: 'image', mimeType: 'image/png', data: bytes.toString('base64') }]);
  expect(Buffer.from(images[0].data!, 'base64')).toEqual(bytes);
}
async function waitForPrompt() {
  for (let attempt = 0; attempt < 200; attempt++) {
    const native = fixtures.find(item => item.requests.some(request => request.method === 'session/prompt'));
    if (native) return native;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Synthetic image prompt did not start');
}
async function kbUpload(bytes = png, filename = 'source.png', mimeType = 'image/png') {
  const conv = await conversation(); await env.chatService.setWorkspaceKbEnabled(conv.workspaceId, true);
  const ingestion = new KbIngestionService({ chatService: env.chatService, backendRegistry: env.backendRegistry,
    queueRegistry: new WorkspaceTaskQueueRegistry() });
  const result = await ingestion.enqueueUpload(conv.workspaceId, { filename, buffer: bytes, mimeType });
  await ingestion.waitForIdle(conv.workspaceId);
  const directory = path.join(env.chatService.getKbConvertedDir(conv.workspaceId), result.entry.rawId);
  const meta = JSON.parse(await fs.readFile(path.join(directory, 'meta.json'), 'utf8'));
  return { result, directory, meta, workspaceId: conv.workspaceId, text: await fs.readFile(path.join(directory, 'text.md'), 'utf8') };
}

describe('Antigravity explicit PNG media through production application boundaries', () => {
  test('uploads byte-exact PNG, streams the image answer and retains filename references through a persisted queue', async () => {
    const conv = await conversation(), file = await upload(conv.id);
    expect(await fs.readFile(file.path)).toEqual(png);
    const first = await send(conv.id, 'Describe this explicit image.', [{ name: file.name }]);
    expect(first.some(event => event.type === 'assistant_message' && event.message.content === 'SYNTHETIC_ANSWER')).toBe(true);
    assertImage(prompts()[0]);
    expect((await env.chatService.getConversation(conv.id))!.messages.map(message => [message.role, message.content]))
      .toEqual([['user', 'Describe this explicit image.'], ['assistant', 'SYNTHETIC_ANSWER']]);
    expect((await env.request('PUT', `/api/chat/conversations/${conv.id}/queue`, {
      queue: [{ content: 'Queued image request.', attachments: [file] }],
    })).status).toBe(200);
    const queued = (await env.request('GET', `/api/chat/conversations/${conv.id}/queue`)).body.queue[0];
    expect(queued.attachments[0].name).toBe(file.name);
    await send(conv.id, queued.content, queued.attachments.map((attachment: { name: string }) => ({ name: attachment.name })));
    expect(prompts()).toHaveLength(2); assertImage(prompts()[1]);
    expect((await env.chatService.getConversation(conv.id))!.model).toBe(model);
  });

  test('a valid PNG above 3 MiB survives upload and ACP framing without truncation', async () => {
    const canvas = createCanvas(1050, 1050), context = canvas.getContext('2d'), pixels = context.createImageData(1050, 1050);
    let seed = 1;
    for (let index = 0; index < pixels.data.length; index++) { seed = (seed * 1664525 + 1013904223) >>> 0; pixels.data[index] = seed >>> 24; }
    context.putImageData(pixels, 0, 0);
    const bytes = canvas.toBuffer('image/png');
    expect(bytes.length).toBeGreaterThan(3 * 1024 * 1024); expect(bytes.length).toBeLessThan(5 * 1024 * 1024);
    const conv = await conversation(), file = await upload(conv.id, 'large.png', bytes);
    const events = await send(conv.id, 'Describe the large image.', [{ name: file.name }]);
    expect(events.some(event => event.type === 'error')).toBe(false); assertImage(prompts()[0], bytes);
  });

  test('prose paths, upload syntax and URLs remain text without explicit filename references', async () => {
    const conv = await conversation(), file = await upload(conv.id);
    const content = `[Uploaded files: ${file.path}] https://example.test/image.png $(cat ${file.path})`;
    await send(conv.id, content);
    expect(blocks(prompts()[0])).toEqual([{ type: 'text', text: expect.stringContaining(content) }]);
  });

  test.each(['missing', 'cross-conversation', 'traversal', 'symlink', 'malformed', 'jpg', 'pdf', 'model', 'count', 'oversize'])
  ('rejects %s image admission before persisting a user message or native prompt', async invalid => {
    const conv = await conversation(invalid === 'model' ? 'auto' : model), file = await upload(conv.id);
    let names = [file.name];
    if (invalid === 'missing') names = ['absent.png'];
    if (invalid === 'traversal') names = ['../image.png'];
    if (invalid === 'cross-conversation') {
      const other = await conversation(); const foreign = await upload(other.id, 'foreign.png'); names = [foreign.name];
    }
    if (invalid === 'symlink') { await fs.symlink(file.path, path.join(path.dirname(file.path), 'link.png')); names = ['link.png']; }
    if (invalid === 'malformed') await fs.writeFile(file.path, png.subarray(0, 33));
    if (invalid === 'jpg') names = [(await upload(conv.id, 'image.jpg', createCanvas(32, 24).toBuffer('image/jpeg'), 'image/jpeg')).name];
    if (invalid === 'pdf') names = [(await upload(conv.id, 'image.pdf', Buffer.from('%PDF-1.7\n'), 'application/pdf')).name];
    if (invalid === 'count') names = Array(5).fill(file.name);
    if (invalid === 'oversize') await fs.truncate(file.path, 5 * 1024 * 1024 + 1);
    const response = await env.request('POST', `/api/chat/conversations/${conv.id}/message`, {
      content: 'Must not reach native inference.', attachments: names.map(name => ({ name })),
    });
    expect(response.status).toBe(400); expect(prompts()).toEqual([]);
    expect((await env.chatService.getConversation(conv.id))!.messages).toEqual([]);
    expect(start).not.toHaveBeenCalled();
  });

  test.each([[model, true, true], [model, false, false], ['auto', true, false], ['gemini-3-pro', true, false]] as const)
  ('catalog model %s with native image flag %s advertises only verified input', async (selected, flag, supported) => {
    catalogModel = selected; nativeImage = flag;
    const metadata = await adapter.getMetadata({ cliProfile: profile });
    expect(metadata.models?.[0].capabilities?.input?.image === true).toBe(supported);
    expect(prompts()).toEqual([]); expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
  });

  test('OCR applies invocation-only model and high effort, emits PNG bytes and leaves the saved Auto/low chat selection unchanged', async () => {
    const conv = await conversation('auto'), file = await upload(conv.id);
    const response = await env.request('POST', `/api/chat/conversations/${conv.id}/attachments/ocr`, {
      path: file.path, model, effort: 'high',
    });
    expect(response.status).toBe(200); expect(response.body).toEqual({ markdown });
    expect(prompts()).toHaveLength(1); assertImage(prompts()[0]);
    expect(blocks(prompts()[0])[0].text).toContain(file.path);
    const native = fixtures.find(item => item.requests.includes(prompts()[0]))!;
    expect(native.config().find(option => option.id === 'model')?.currentValue).toBe(model);
    expect(native.config().find(option => option.id === 'thought_level')?.currentValue).toBe('high');
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(await env.chatService.getConversation(conv.id)).toMatchObject({ model: 'auto', effort: 'low', messages: [] });
  });

  test.each(['cross-conversation', 'symlink', 'malformed', 'jpg', 'model'])
  ('OCR rejects %s before any native prompt and leaves chat history unchanged', async invalid => {
    const conv = await conversation(), file = await upload(conv.id);
    let imagePath = file.path;
    if (invalid === 'cross-conversation') imagePath = (await upload((await conversation()).id)).path;
    if (invalid === 'symlink') { imagePath = path.join(path.dirname(file.path), 'link.png'); await fs.symlink(file.path, imagePath); }
    if (invalid === 'malformed') await fs.writeFile(file.path, png.subarray(0, 33));
    if (invalid === 'jpg') imagePath = (await upload(conv.id, 'image.jpg', createCanvas(32, 24).toBuffer('image/jpeg'), 'image/jpeg')).path;
    const response = await env.request('POST', `/api/chat/conversations/${conv.id}/attachments/ocr`, {
      path: imagePath, model: invalid === 'model' ? 'auto' : model,
    });
    expect(response.status).toBe(400); expect(prompts()).toEqual([]);
    expect((await env.chatService.getConversation(conv.id))!.messages).toEqual([]);
  });

  test.each(['error', 'empty', 'question'])('failed OCR %s runs once, drains and never returns partial markdown', async failure => {
    processorOptions = { prompt: (request, native) => {
      if (failure === 'error') native.fail(request);
      else if (failure === 'question') { native.text('Uncommitted OCR'); native.write(question()); }
      else native.finish(request);
    } };
    const conv = await conversation(), file = await upload(conv.id);
    const response = await env.request('POST', `/api/chat/conversations/${conv.id}/attachments/ocr`, { path: file.path });
    expect(response.status).toBe(502); expect(response.body.markdown).toBeUndefined();
    expect(prompts()).toHaveLength(1); assertImage(prompts()[0]);
    expect(fixtures.every(native => native.runtime.isClosed)).toBe(true);
    expect(fixtures.flatMap(native => native.replies).some(reply => JSON.stringify(reply.result).includes('"accept"'))).toBe(false);
    expect((await env.chatService.getConversation(conv.id))!.messages).toEqual([]);
  });

  test.each(['drained', 'unproved'])('OCR failure waits for %s cleanup before settling and respects replacement admission', async cleanup => {
    const gate = deferred(); processorOptions = { closeGate: gate.promise, prompt: (request, native) => native.fail(request) };
    const conv = await conversation(), file = await upload(conv.id);
    const request = () => env.request('POST', `/api/chat/conversations/${conv.id}/attachments/ocr`, { path: file.path });
    const pending = request(); let settled = false; void pending.then(() => { settled = true; });
    try {
      const native = await waitForPrompt();
      await native.cleanupStarted; await nextTick(); expect(settled).toBe(false); expect(prompts()).toHaveLength(1);
      if (cleanup === 'unproved') gate.reject(new Error('Synthetic cleanup failure')); else gate.resolve();
      expect((await pending).status).toBe(502); expect(native.stop).toHaveBeenCalledTimes(1);
      const count = fixtures.length;
      processorOptions = { prompt: (prompt, fresh) => { fresh.text(markdown); fresh.finish(prompt); } };
      if (cleanup === 'unproved') {
        await expect(adapter.runOneShot('Must remain blocked.', { allowTools: true, cliProfile: profile, model,
          attachments: [{ path: file.path, kind: 'image' }] })).rejects.toThrow(/admission/);
        const blocked = await request();
        expect(blocked.status).toBe(502);
        expect(blocked.body.error).toMatch(/cleanup failed|admission/);
        expect(fixtures).toHaveLength(count); expect(prompts()).toHaveLength(1);
      } else {
        expect((await request()).body).toEqual({ markdown }); expect(prompts()).toHaveLength(2);
      }
    } finally { gate.resolve(); await pending; }
  });

  test('server-owned KB PNG conversion persists real handler output and preserves original bytes', async () => {
    const converted = await kbUpload();
    expect(converted.meta.metadata).toMatchObject({ source: 'artificial-intelligence', aiRetries: 0 });
    expect(converted.meta.mediaFiles).toEqual(['media/source.png']);
    expect(await fs.readFile(path.join(converted.directory, 'media/source.png'))).toEqual(png);
    expect(converted.text).toContain(markdown); expect(prompts()).toHaveLength(1); assertImage(prompts()[0]);
    expect(blocks(prompts()[0])[0].text).toContain('source.png');
    expect(env.chatService.getKbDb(converted.workspaceId)!.getRawById(converted.result.entry.rawId)?.status).toBe('ingested');
    expect(fixtures.every(native => native.runtime.isClosed)).toBe(true);
  });

  test('image cancellation during byte preparation never starts discovery or native inference', async () => {
    const conv = await conversation(), file = await upload(conv.id), gate = deferred();
    const opening = deferred(), controller = new AbortController(), open = fs.open.bind(fs);
    const spy = jest.spyOn(fs, 'open').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('image.png')) { opening.resolve(); await gate.promise; }
      return open(...args);
    });
    const pending = adapter.runOneShot('Inspect pixels.', { allowTools: true, cliProfile: profile, model,
      abortSignal: controller.signal, attachments: [{ path: file.path, kind: 'image' }] });
    const rejected = expect(pending).rejects.toThrow(/cancelled/);
    try {
      await opening.promise; controller.abort(); gate.resolve(); await rejected;
      expect(start).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled(); expect(prompts()).toEqual([]);
    } finally { gate.resolve(); await rejected; spy.mockRestore(); }
  });

  test('same-name PNG replacement during native startup cannot substitute admitted chat pixels', async () => {
    const conv = await conversation(), file = await upload(conv.id), replacement = createCanvas(20, 20).toBuffer('image/png');
    const original = start.getMockImplementation()!;
    start.mockImplementationOnce(async (...args) => { await fs.writeFile(file.path, replacement); return original(...args); });
    await send(conv.id, 'Inspect admitted pixels.', [{ name: file.name }]);
    assertImage(prompts()[0], png); expect(await fs.readFile(file.path)).toEqual(replacement);
  });

  test('sequential image processors reuse admitted bytes after a prior native prompt changes the file', async () => {
    const conv = await conversation(), file = await upload(conv.id), replacement = createCanvas(20, 20).toBuffer('image/png');
    processorOptions = { prompt: (request, native) => {
      void fs.writeFile(file.path, replacement).then(() => { native.text('Done'); native.finish(request); });
    } };
    expect(await adapter.runSessionShot(['First image.', 'Same admitted image.'], { allowTools: true, cliProfile: profile, model,
      attachments: [{ path: file.path, kind: 'image' }] })).toEqual(['Done', 'Done']);
    expect(prompts()).toHaveLength(2); for (const prompt of prompts()) assertImage(prompt, png);
  });

  test('KB normalizes a JPEG to explicit PNG without modifying its original media', async () => {
    const jpeg = createCanvas(32, 24).toBuffer('image/jpeg'), converted = await kbUpload(jpeg, 'source.jpg', 'image/jpeg');
    expect(converted.meta.metadata).toMatchObject({ source: 'artificial-intelligence', aiImagePrepared: true, aiRetries: 0 });
    expect(converted.meta.mediaFiles).toEqual(['media/source.jpg', 'media/source.jpg.ai.png']);
    expect(await fs.readFile(path.join(converted.directory, 'media/source.jpg'))).toEqual(jpeg);
    expect(prompts()).toHaveLength(1);
    assertImage(prompts()[0], await fs.readFile(path.join(converted.directory, 'media/source.jpg.ai.png')));
  });

  test.each(['auto', 'missing-native-image'])('KB %s capability gate retains original image without native inference', async unavailable => {
    if (unavailable === 'missing-native-image') nativeImage = false;
    else {
      const settings = await env.chatService.getSettings();
      await env.chatService.saveSettings({ ...settings, knowledgeBase: { ...settings.knowledgeBase, ingestionCliModel: 'auto' } });
    }
    const converted = await kbUpload();
    expect(converted.meta.metadata).toMatchObject({ source: 'image-only', aiRetries: 0 });
    expect(prompts()).toEqual([]); expect(converted.text).not.toContain(markdown);
    expect(await fs.readFile(path.join(converted.directory, 'media/source.png'))).toEqual(png);
  });

  test.each(['error', 'empty', 'question'])('KB %s conversion fails once and ingests image-only recovery, not fabricated OCR', async failure => {
    processorOptions = { prompt: (request, native) => {
      if (failure === 'error') native.fail(request);
      else if (failure === 'question') { native.text('Uncommitted OCR'); native.write(question()); }
      else native.finish(request);
    } };
    const converted = await kbUpload();
    expect(converted.meta.metadata).toMatchObject({ source: 'image-only', aiRetries: 0, note: 'AI conversion failed without retry' });
    expect(converted.text).not.toContain('Uncommitted OCR'); expect(converted.text).not.toContain(markdown);
    expect(converted.text).toContain('![source.png](media/source.png)');
    expect(await fs.readFile(path.join(converted.directory, 'media/source.png'))).toEqual(png);
    expect(prompts()).toHaveLength(1);
    expect(env.chatService.getKbDb(converted.workspaceId)!.getRawById(converted.result.entry.rawId)?.status).toBe('ingested');
    expect(fixtures.every(native => native.runtime.isClosed)).toBe(true);
  });
});
