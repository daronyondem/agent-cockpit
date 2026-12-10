import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import {
  AntigravityArtifacts,
  decodeAntigravityCanonicalBase64,
  sniffAntigravityImageMime,
  toAntigravitySnakeCase,
} from '../src/services/backends/antigravityArtifacts';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { chatCandidate, chatRuntime, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';
import type { AntigravityRpcMessage, CliProfile } from '../src/types';

describe('Antigravity explicit artifact delivery (A41)', () => {
  let root: string;
  let workspace: string;
  let uploads: string;
  let siblingUploads: string;
  const fixtures: ChatRuntimeFixture[] = [];

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ag-artifacts-unit-')));
    workspace = path.join(root, 'workspace');
    uploads = path.join(root, 'artifacts', 'conv-1');
    siblingUploads = path.join(root, 'artifacts', 'conv-2');
    await fs.mkdir(workspace, { recursive: true });
    await fs.mkdir(uploads, { recursive: true });
    await fs.mkdir(siblingUploads, { recursive: true });
  });

  afterEach(async () => {
    await Promise.allSettled(fixtures.splice(0).map(item => item.runtime.close()));
    await fs.rm(root, { recursive: true, force: true });
  });

  function updateFrame(update: Record<string, unknown>, sessionId = 'native-session'): AntigravityRpcMessage {
    return { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } };
  }

  test('validates canonical base64 strictly and rejects malformed or oversized payloads', () => {
    const sample = Buffer.from('explicit-artifact-bytes');
    expect(decodeAntigravityCanonicalBase64(sample.toString('base64'))).toEqual(sample);
    expect(decodeAntigravityCanonicalBase64('')).toBeNull();
    expect(decodeAntigravityCanonicalBase64('abc')).toBeNull();
    expect(decodeAntigravityCanonicalBase64('not-base64!!!')).toBeNull();
    expect(decodeAntigravityCanonicalBase64(sample.toString('base64'), 5)).toBeNull();
  });

  test('projects completed embedded binary resources, file:// resource_links, and FILE_DELIVERY markers with scoped sourceToolId and dedup', async () => {
    const generation = Symbol();
    const collector = new AntigravityArtifacts('native-session', generation, 'turn-42', workspace, uploads);

    const chartBytes = Buffer.from('PNG_BYTES_HERE');
    const secondImgBytes = Buffer.from('SECOND_IMAGE_BYTES');
    const embeddedEvents = await collector.collect(updateFrame({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tool/embed',
      kind: 'other',
      status: 'completed',
      content: [
        { type: 'content', content: { type: 'resource', resource: { uri: 'agy://out/chart', name: 'Chart Output', mimeType: 'image/png', blob: chartBytes.toString('base64') } } },
        // Duplicate bytes in the same update must deduplicate by SHA-256.
        { type: 'content', content: { type: 'image', mimeType: 'image/png', data: chartBytes.toString('base64') } },
        // Distinct image block without uri/name uses sha16 fallback filename.
        { type: 'image', mimeType: 'image/jpeg', data: secondImgBytes.toString('base64') },
        // Invalid base64 blob is ignored cleanly.
        { type: 'resource', resource: { blob: 'not-valid-base64!' } },
        // Embedded text resource is outcome text only, never a binary download.
        { type: 'content', content: { type: 'resource', resource: { uri: 'agy://out/note.txt', text: 'not a file download' } } },
      ],
    }), generation);
    expect(embeddedEvents).toHaveLength(2);
    expect(embeddedEvents[0]).toEqual({
      type: 'artifact',
      dataBase64: chartBytes.toString('base64'),
      filename: 'Chart_Output.png',
      mimeType: 'image/png',
      title: 'Chart Output',
      sourceToolId: 'antigravity:turn-42:tool%2Fembed',
    });
    expect(embeddedEvents[1]).toMatchObject({
      type: 'artifact',
      dataBase64: secondImgBytes.toString('base64'),
      mimeType: 'image/jpeg',
    });
    // Settled tool ignores duplicate update.
    expect(await collector.collect(updateFrame({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tool/embed',
      status: 'completed',
    }), generation)).toEqual([]);

    // Write a workspace file via an edit tool (no resource_link yet) -> records authorship, emits no artifact until explicit delivery.
    const reportPath = path.join(workspace, 'summary.csv');
    await fs.writeFile(reportPath, 'metric,value\nlatency,12\n');
    const writeEvents = await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'write-1',
      kind: 'edit',
      name: 'write_file',
      status: 'completed',
      rawInput: { Path: reportPath },
      content: [{ type: 'diff', path: reportPath, newText: 'metric,value\nlatency,12\n' }],
    }), generation);
    expect(writeEvents).toEqual([]);

    // Deliver via FILE_DELIVERY -> attributes sourceToolId to write-1!
    const delivered = await collector.deliver([reportPath], generation);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      type: 'artifact',
      dataBase64: Buffer.from('metric,value\nlatency,12\n').toString('base64'),
      filename: 'summary.csv',
      mimeType: 'text/csv',
      sourceToolId: 'antigravity:turn-42:write-1',
    });

    // Subsequent resource_link to the exact same file deduplicates.
    const duplicateLink = await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'exec-1',
      kind: 'execute',
      status: 'completed',
      content: [{ type: 'resource_link', uri: pathToFileURL(reportPath).href, name: 'summary.csv' }],
    }), generation);
    expect(duplicateLink).toEqual([]);

    // File inside this conversation's attachmentRoot is permitted; sibling conversation uploads and hidden .git files are rejected.
    const convUploadFile = path.join(uploads, 'prepared.json');
    const siblingFile = path.join(siblingUploads, 'other.json');
    const gitConfig = path.join(workspace, '.git', 'config');
    await fs.mkdir(path.dirname(gitConfig), { recursive: true });
    await fs.writeFile(convUploadFile, '{"ok":true}');
    await fs.writeFile(siblingFile, '{"leak":true}');
    await fs.writeFile(gitConfig, '[core]');

    const uploadLinkEvents = await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'exec-2',
      kind: 'execute',
      status: 'completed',
      content: [
        { type: 'resource_link', uri: pathToFileURL(convUploadFile).href, name: 'Prepared JSON', mimeType: 'application/json' },
        { type: 'resource_link', uri: pathToFileURL(path.join(workspace, 'does-not-exist.txt')).href },
        { type: 'resource_link', uri: pathToFileURL(siblingFile).href },
        { type: 'resource_link', uri: pathToFileURL(gitConfig).href },
        { type: 'resource_link', uri: 'https://remote.example/secret.csv' },
        { type: 'resource_link', uri: ':::malformed-uri' },
      ],
    }), generation);
    expect(uploadLinkEvents).toHaveLength(1);
    expect(uploadLinkEvents[0]).toMatchObject({
      filename: 'prepared.json',
      title: 'Prepared JSON',
      mimeType: 'application/json',
      sourceToolId: 'antigravity:turn-42:exec-2',
    });
  });

  test('rejects symlink escapes, outside-workspace paths, failed/read tools, and FILE_DELIVERY without completed output work', async () => {
    const generation = Symbol();
    const collector = new AntigravityArtifacts('native-session', generation, 'turn-sec', workspace, uploads);

    const outsideSecret = path.join(root, 'outside-secret.txt');
    await fs.writeFile(outsideSecret, 'TOP_SECRET');
    const symlinkInside = path.join(workspace, 'escape.txt');
    await fs.symlink(outsideSecret, symlinkInside);
    const validInside = path.join(workspace, 'legit.txt');
    await fs.writeFile(validInside, 'LEGIT_DATA');

    // Without completed output-capable tool work, FILE_DELIVERY cannot exfiltrate pre-existing files.
    expect(await collector.collect(updateFrame({ sessionUpdate: 'agent_message_chunk' }), generation)).toEqual([]);
    expect(await collector.collect(updateFrame({ sessionUpdate: 'tool_call', toolCallId: 'x' }, 'foreign-session'), generation)).toEqual([]);
    expect(await collector.collect(updateFrame({ sessionUpdate: 'tool_call', toolCallId: 'x' }), Symbol())).toEqual([]);
    expect(await collector.deliver([validInside], Symbol())).toEqual([]);
    await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'read-only',
      kind: 'read',
      status: 'completed',
      content: [{ type: 'resource_link', uri: pathToFileURL(validInside).href }],
    }), generation);
    expect(await collector.deliver([validInside], generation)).toEqual([]);

    // Failed output tool does not unlock delivery or emit artifacts.
    expect(await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'failed-exec',
      kind: 'execute',
      status: 'failed',
      content: [{ type: 'resource_link', uri: pathToFileURL(validInside).href }],
    }), generation)).toEqual([]);
    expect(await collector.deliver([validInside], generation)).toEqual([]);

    // Completed execute unlocks delivery for legit workspace file, but still blocks outside & symlink paths.
    await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'ok-exec',
      kind: 'execute',
      status: 'completed',
    }), generation);
    const results = await collector.deliver([outsideSecret, symlinkInside, validInside], generation);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      filename: 'legit.txt',
      dataBase64: Buffer.from('LEGIT_DATA').toString('base64'),
    });
  });

  test('persists explicit artifacts into ArtifactStore via ChatRouter and serves authenticated downloads', async () => {
    let env: ChatRouterEnv | undefined;
    try {
      env = await createChatRouterEnv({ configureDefaultCli: false });
      const reportFile = path.join(workspace, 'quarterly.csv');
      await fs.writeFile(reportFile, 'q,rev\nQ4,900\n');

      const cf = chatRuntime(chatCandidate({ profile: { id: 'ag-route-art', name: 'Antigravity', harness: 'antigravity', authMode: 'account', createdAt: '', updatedAt: '' }, cwd: workspace, workspaceId: 'unit' }), {
        prompt: (request, native) => {
          native.update({
            sessionUpdate: 'tool_call',
            toolCallId: 'w1',
            kind: 'edit',
            name: 'write_file',
            status: 'completed',
            rawInput: { Path: reportFile },
            content: [{ type: 'diff', path: reportFile, newText: 'q,rev\nQ4,900\n' }],
          });
          native.text(`Generated report.\n<!-- FILE_DELIVERY:${reportFile} -->`);
          native.finish(request);
        },
      });
      fixtures.push(cf);

      const sessions = new AntigravitySessions(async () => {
        await cf.runtime.prepare({});
        return cf.runtime;
      });
      const adapter = new AntigravityAdapter({ workingDir: workspace, sessions });
      env.backendRegistry.register(adapter);

      const profile: CliProfile = {
        id: 'ag-route-art',
        name: 'Antigravity',
        harness: 'antigravity',
        authMode: 'account',
        createdAt: '',
        updatedAt: '',
      };
      const settings = await env.chatService.getSettings();
      await env.chatService.saveSettings({ ...settings, cliProfiles: [profile] });

      // Bypass preflight binary check in synthetic unit test via spy.
      const runtimeSpy = jest.spyOn(require('../src/services/backends/antigravityRuntime'), 'resolveAntigravityChatRuntime')
        .mockResolvedValue({
          command: '/bin/agy',
          args: ['acp'],
          cwd: workspace,
          env: {},
          executable: { path: '/bin/agy', sha256: 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a', identity: '[]' },
          fingerprint: 'unit-fp',
          launchPolicy: 'local-reviewed-chat',
        });
      const helperSpy = jest.spyOn(require('../src/services/backends/antigravityNativeHelper'), 'resolveAntigravityNativeHelper')
        .mockResolvedValue({ path: '/bin/helper', sha256: '0'.repeat(64) });

      try {
        const conv = await env.chatService.createConversation('Art route', workspace, 'antigravity', 'native-model', 'low', profile.id);
        const socket = await env.connectWs(conv.id);
        const reading = env.readWsEvents(socket, 15_000);
        const post = await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'Export CSV' });
        expect(post.status).toBe(200);
        const frames = await reading as Array<Record<string, any>>;
        socket.close();

        const artFrame = frames.find(frame => frame.type === 'artifact');
        expect(artFrame?.artifact).toMatchObject({ filename: 'quarterly.csv', mimeType: 'text/csv' });

        const dl = await env.request('GET', `/api/chat/conversations/${conv.id}/files/quarterly.csv?mode=download`);
        expect(dl.status).toBe(200);
        expect(dl.body).toBe('q,rev\nQ4,900\n');
      } finally {
        runtimeSpy.mockRestore();
        helperSpy.mockRestore();
        await adapter.shutdown({ permanent: true });
      }
    } finally {
      if (env) await destroyChatRouterEnv(env);
    }
  });

  test('captures trajectory-scoped generate_image outputs from <brainRoot>/<sessionId>, isolates prior-turn baselines, and validates magic bytes', async () => {
    expect(toAntigravitySnakeCase('NeonCubeBadge.png')).toBe('neon_cube_badge');
    expect(toAntigravitySnakeCase('Hero Banner 2')).toBe('hero_banner_2');

    const pngBytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('IHDR_FAKE_1')]);
    const pngBytes2 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('IHDR_FAKE_2')]);
    const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const gifBytes = Buffer.from('GIF89a\x01\x00\x01\x00');
    const webpBytes = Buffer.from('RIFF\x10\x00\x00\x00WEBP8 ');
    const bmpBytes = Buffer.from([0x42, 0x4d, 0x1a, 0x00, 0x00, 0x00]);
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>');

    expect(sniffAntigravityImageMime(pngBytes, '.png')).toBe('image/png');
    expect(sniffAntigravityImageMime(jpgBytes, '.jpg')).toBe('image/jpeg');
    expect(sniffAntigravityImageMime(gifBytes, '.gif')).toBe('image/gif');
    expect(sniffAntigravityImageMime(webpBytes, '.webp')).toBe('image/webp');
    expect(sniffAntigravityImageMime(bmpBytes, '.bmp')).toBe('image/bmp');
    expect(sniffAntigravityImageMime(svgBytes, '.svg')).toBe('image/svg+xml');
    expect(sniffAntigravityImageMime(Buffer.from('not-an-image'), '.png')).toBeNull();

    const brainRoot = path.join(root, '.gemini', 'antigravity-cli', 'brain');
    const sessionId = '11111111-2222-3333-4444-555555555555';
    const sessionBrain = path.join(brainRoot, sessionId);
    const foreignBrain = path.join(brainRoot, '99999999-9999-9999-9999-999999999999');
    await fs.mkdir(sessionBrain, { recursive: true });
    await fs.mkdir(foreignBrain, { recursive: true });

    // Pre-existing image from Turn 1 must NOT be re-emitted or exfiltrable via FILE_DELIVERY in Turn 2.
    const oldTurnPng = path.join(sessionBrain, 'old_icon_1700000000000.png');
    await fs.writeFile(oldTurnPng, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('OLD_TURN')]));
    await fs.writeFile(path.join(foreignBrain, 'neon_cube_1700000000009.png'), pngBytes);

    const generation = Symbol();
    const collector = new AntigravityArtifacts(sessionId, generation, 'turn-img', workspace, uploads, brainRoot);
    await collector.prepareTurn();

    // Non-image fake PNG and symlink inside sessionBrain must be skipped.
    await fs.writeFile(path.join(sessionBrain, 'corrupt_1700000000001.png'), 'NOT_REAL_PNG_MAGIC');
    const outsidePng = path.join(root, 'outside.png');
    await fs.writeFile(outsidePng, pngBytes);
    await fs.symlink(outsidePng, path.join(sessionBrain, 'escape_1700000000002.png'));

    // Start two generate_image calls in Turn 2 and write two new valid PNGs into sessionBrain.
    expect(await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'gen-1',
      kind: 'other',
      name: 'generate_image',
      title: 'Run generate_image',
      status: 'in_progress',
      rawInput: { Prompt: 'A neon cube', ImageName: 'NeonCube' },
    }, sessionId), generation)).toEqual([]);

    const gen1File = path.join(sessionBrain, 'neon_cube_1700000000010.png');
    const gen2File = path.join(sessionBrain, 'second_badge_1700000000020.png');
    await fs.writeFile(gen1File, pngBytes);
    await fs.writeFile(gen2File, pngBytes2);

    const firstOut = await collector.collect(updateFrame({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'gen-1',
      kind: 'other',
      name: 'generate_image',
      title: 'Run generate_image',
      status: 'completed',
    }, sessionId), generation);
    expect(firstOut).toEqual([{
      type: 'artifact',
      dataBase64: pngBytes.toString('base64'),
      filename: 'neon_cube_1700000000010.png',
      mimeType: 'image/png',
      title: 'NeonCube',
      sourceToolId: 'antigravity:turn-img:gen-1',
    }]);

    // Second generate_image call in same turn claims the remaining unclaimed image.
    const secondOut = await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'gen-2',
      kind: 'other',
      name: 'generate_image',
      title: 'Run generate_image',
      status: 'completed',
      rawInput: { Prompt: 'A gold badge', ImageName: 'SecondBadge' },
    }, sessionId), generation);
    expect(secondOut).toEqual([{
      type: 'artifact',
      dataBase64: pngBytes2.toString('base64'),
      filename: 'second_badge_1700000000020.png',
      mimeType: 'image/png',
      title: 'SecondBadge',
      sourceToolId: 'antigravity:turn-img:gen-2',
    }]);

    // Assistant FILE_DELIVERY pointing to gen1File deduplicates by SHA-256, and oldTurnPng stays blocked.
    expect(await collector.deliver([gen1File, oldTurnPng], generation)).toEqual([]);
  });

  test('awaits background image-generator subagent completion via transcript_full.jsonl, skips rejected drafts, and returns wake-up text', async () => {
    const brainRoot = path.join(root, '.gemini', 'antigravity-cli', 'brain');
    const sessionId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const subagentId = '12345678-1234-4abc-8def-1234567890ab';
    const rootBrain = path.join(brainRoot, sessionId);
    const rootLogs = path.join(rootBrain, '.system_generated', 'logs');
    const subLogs = path.join(brainRoot, subagentId, '.system_generated', 'logs');
    await fs.mkdir(rootLogs, { recursive: true });
    await fs.mkdir(subLogs, { recursive: true });

    const draftPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('DRAFT_V1')]);
    const finalJpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('FINAL_NANO_BANANA_3')]);

    // Pre-existing transcript line before this turn.
    const rootTranscript = path.join(rootLogs, 'transcript_full.jsonl');
    await fs.writeFile(rootTranscript, `${JSON.stringify({ step_index: 0, type: 'USER_INPUT', status: 'DONE', content: 'old' })}\n`);

    const generation = Symbol();
    const collector = new AntigravityArtifacts(sessionId, generation, 'turn-sub', workspace, uploads, brainRoot);
    await collector.prepareTurn();

    // Main agent calls invoke_subagent(TypeName: "image-generator") and session/prompt returns early.
    expect(await collector.collect(updateFrame({
      sessionUpdate: 'tool_call',
      toolCallId: 'sub-call-1',
      kind: 'other',
      name: 'invoke_subagent',
      title: 'Run invoke_subagent',
      status: 'completed',
      rawInput: { TypeName: 'image-generator', Role: 'Icon Designer', Prompt: 'Create prism icon' },
    }, sessionId), generation)).toEqual([]);
    expect(collector.hasPendingSubagentImageGen).toBe(true);

    // Root transcript records subagent creation + initial "started" planner response.
    await fs.appendFile(rootTranscript, [
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [{ name: 'invoke_subagent', args: { TypeName: 'image-generator', Prompt: 'Create prism icon' } }],
      }),
      JSON.stringify({
        step_index: 2,
        type: 'GENERIC',
        status: 'DONE',
        content: `Created the following subagent:\n{\n  "conversationId": "${subagentId}"\n}`,
      }),
      JSON.stringify({
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: 'I have started generating the icon.',
      }),
    ].join('\n') + '\n');

    const draftPath = path.join(rootBrain, 'prism_1700000000100.png');
    const finalPath = path.join(rootBrain, 'prism_1700000000200.jpg');

    // Simulate background subagent writing a rejected draft, then final image, then send_message + root wake-up!
    setTimeout(() => {
      void (async () => {
        await fs.writeFile(draftPath, draftPng);
        await fs.writeFile(finalPath, finalJpg);
        await fs.writeFile(path.join(subLogs, 'transcript_full.jsonl'), [
          JSON.stringify({ step_index: 0, type: 'SYSTEM_MESSAGE', status: 'DONE', content: 'brief' }),
          JSON.stringify({
            step_index: 1,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            tool_calls: [{ name: 'send_message', args: { Recipient: sessionId, Message: `${finalPath} — Final prism icon.` } }],
          }),
          JSON.stringify({ step_index: 2, type: 'GENERIC', status: 'DONE', content: 'Message sent' }),
        ].join('\n') + '\n');
        await fs.appendFile(rootTranscript, [
          JSON.stringify({
            step_index: 4,
            type: 'SYSTEM_MESSAGE',
            status: 'DONE',
            content: `<SYSTEM_MESSAGE>\n[Message] sender=${subagentId} content=${finalPath} — Final prism icon.\n</SYSTEM_MESSAGE>`,
          }),
          JSON.stringify({
            step_index: 5,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            content: 'Your prism icon is ready!',
          }),
        ].join('\n') + '\n');
      })();
    }, 60);

    const wakeUp = await collector.awaitPendingSubagents(() => false);
    expect(wakeUp).toBe('Your prism icon is ready!');

    const delivered = await collector.deliver([], generation);
    expect(delivered).toEqual([{
      type: 'artifact',
      dataBase64: finalJpg.toString('base64'),
      filename: 'prism_1700000000200.jpg',
      mimeType: 'image/jpeg',
      sourceToolId: 'antigravity:turn-sub:sub-call-1',
    }]);
  });
});
