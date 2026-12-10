import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { spawnSync } from 'child_process';
import { setTimeout as delay } from 'timers/promises';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { AntigravityProcessIdentity, CliProfile, ModelOption } from '../src/types';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { sniffAntigravityImageMime } from '../src/services/backends/antigravityArtifacts';
import { ANTIGRAVITY_VERIFIED_IMAGE_MODELS } from '../src/services/backends/antigravityAttachments';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { ANTIGRAVITY_REVIEWED_SHA256, inspectAntigravityExecutable, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from '../test/helpers/chatEnv';

export function antigravityImageGenReport(results: Record<string, unknown>, meta: {
  helperSha256: string | null;
  revision: string;
  dirty: boolean;
}) {
  return {
    schemaVersion: 1,
    scope: 'native-generate-image-and-edit',
    cliVersion: '1.5.9',
    executableSha256: ANTIGRAVITY_REVIEWED_SHA256,
    helperSha256: meta.helperSha256,
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    revision: /^[a-f0-9]{40}$/.test(meta.revision) ? meta.revision : null,
    dirty: meta.dirty,
    passed: Boolean(results.passed),
    model: typeof results.model === 'string' ? results.model : null,
    inferenceAttempts: typeof results.inferenceAttempts === 'number' ? results.inferenceAttempts : 0,
    promptRetried: false,
    realAdapter: true,
    sharedTerminalAuth: true,
    imageGenToolProjected: Boolean(results.imageGenToolProjected),
    textToImageArtifactEmitted: Boolean(results.textToImageArtifactEmitted),
    textToImageDecodedValid: Boolean(results.textToImageDecodedValid),
    textToImageDimensions: results.textToImageDimensions || null,
    priorTurnBrainIsolated: Boolean(results.priorTurnBrainIsolated),
    referenceImageEditVerified: Boolean(results.referenceImageEditVerified),
    editedImageDimensions: results.editedImageDimensions || null,
    crossConversationIsolated: Boolean(results.crossConversationIsolated),
    observedProcessesGone: Boolean(results.observedProcessesGone),
    cleanupVerified: Boolean(results.cleanupVerified),
  };
}

function makeReferencePng(): Buffer {
  const canvas = createCanvas(256, 256);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#d92d20';
  ctx.beginPath();
  ctx.arc(128, 128, 84, 0, Math.PI * 2);
  ctx.fill();
  return canvas.toBuffer('image/png');
}

async function main(): Promise<void> {
  process.env.LOG_LEVEL ||= 'warn';
  assert.equal(process.env.ANTIGRAVITY_IMAGEGEN_PROBE, '1', 'Set ANTIGRAVITY_IMAGEGEN_PROBE=1 for real native image generation verification');
  assert.equal(process.platform, 'darwin');
  assert.equal(process.arch, 'arm64');
  assert.match(process.version, /^v26\./);
  assert.equal(process.env.AUTO_UPDATER_TEST_MODE, undefined);

  const repo = await fs.realpath(path.resolve(__dirname, '..'));
  const helper = await resolveAntigravityNativeHelper(repo);
  const command = process.env.ANTIGRAVITY_PROBE_COMMAND
    || process.env.ANTIGRAVITY_CHAT_COMMAND
    || path.join(process.env.HOME || '', '.local/bin/agy');
  const cliPin = await inspectAntigravityExecutable(command);
  assert.match(cliPin.sha256, /^[a-f0-9]{64}$/);
  await verifyAntigravityExecutable(helper);
  const inspector = antigravityMacInspector(helper);

  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const dirty = Boolean(spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim());

  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-imagegen-'));
  await fs.chmod(root, 0o700);
  const workspace = path.join(root, 'workspace');
  await fs.mkdir(workspace, { recursive: true, mode: 0o700 });
  await fs.writeFile(
    path.join(workspace, 'AGENTS.md'),
    '# Synthetic image generation fixture\nFollow user instructions directly in this isolated test workspace. Use the built-in generate_image tool when asked; do not run shell commands or external scripts.\n',
    { mode: 0o600 },
  );

  const results: Record<string, unknown> = {
    passed: false,
    inferenceAttempts: 0,
  };

  const observedOwners: AntigravityProcessIdentity[] = [];
  const origRequest = AntigravityAcpClient.prototype.request;
  AntigravityAcpClient.prototype.request = function(method, params, timeout, confirmed) {
    const pid = this.process.pid;
    if (pid && pid > 1) {
      void inspector.snapshot([pid]).then(snap => {
        for (const item of snap) {
          if ((item.pid === pid || item.parent === pid) && !item.zombie) observedOwners.push(item);
        }
      }).catch(() => {});
    }
    return origRequest.call(this, method, params, timeout, confirmed);
  };

  let fixture: ChatRouterEnv | undefined;
  let adapter: AntigravityAdapter | undefined;
  let failure: unknown;

  try {
    fixture = await createChatRouterEnv({ configureDefaultCli: false });
    adapter = new AntigravityAdapter({ workingDir: workspace });
    fixture.backendRegistry.register(adapter);

    const profile: CliProfile = {
      id: 'ag-imagegen-fixture',
      name: 'Antigravity ImageGen Fixture',
      harness: 'antigravity',
      authMode: 'account',
      command: cliPin.path,
      createdAt: '',
      updatedAt: '',
    };
    const settings = await fixture.chatService.getSettings();
    await fixture.chatService.saveSettings({ ...settings, cliProfiles: [profile], defaultCliProfileId: profile.id });

    const metadata = await adapter.getMetadata({ cliProfile: profile });
    const models = (metadata.models || []) as ModelOption[];
    const model = models.find(item => ANTIGRAVITY_VERIFIED_IMAGE_MODELS.has(item.id) && item.capabilities?.input?.image) || models[0];
    assert.ok(model, 'Expected native Antigravity model');
    results.model = model.id;

    const conv = await fixture.chatService.createConversation('ImageGen Verification', workspace, 'antigravity', model.id, 'low', profile.id);
    const otherConv = await fixture.chatService.createConversation('Other Conversation', workspace, 'antigravity', model.id, 'low', profile.id);
    for (const target of [conv, otherConv]) {
      await fixture.chatService.setWorkspaceMemoryEnabled(target.workspaceId, false);
      await fixture.chatService.setWorkspaceKbEnabled(target.workspaceId, false);
      await fixture.chatService.setWorkspaceContextEnabled(target.workspaceId, false);
      await fixture.chatService.setWorkspaceRoutinesEnabled(target.workspaceId, false);
    }

    async function sendTurn(content: string, attachments?: Array<{ name: string }>): Promise<BrowserStreamFrame[]> {
      fixture!.wsFns.clearBuffer(conv.id);
      const socket = await fixture!.connectWs(conv.id);
      const frames: BrowserStreamFrame[] = [];
      let doneResolve!: () => void;
      let doneReject!: (err: Error) => void;
      const donePromise = new Promise<void>((res, rej) => { doneResolve = res; doneReject = rej; });
      const timer = setTimeout(() => doneReject(new Error('Timed out waiting for image generation stream done')), 240_000);
      const answered = new Set<string>();

      socket.on('message', raw => {
        const frame = JSON.parse(raw.toString()) as BrowserStreamFrame;
        frames.push(frame);
        if (frame.type === 'tool_activity' && frame.tool === 'AskUserQuestion' && (frame as any).decisionBound && typeof frame.id === 'string' && !answered.has(frame.id)) {
          answered.add(frame.id);
          void fixture!.request('POST', `/api/chat/conversations/${conv.id}/input`, {
            content: 'Allow',
            inputRequestId: frame.id,
          }).then(res => {
            if (res.status !== 200) doneReject(new Error(`Permission approval failed: ${res.status}`));
          });
        }
        if (frame.type === 'done') {
          clearTimeout(timer);
          doneResolve();
        }
      });

      try {
        results.inferenceAttempts = Number(results.inferenceAttempts || 0) + 1;
        const post = await fixture!.request('POST', `/api/chat/conversations/${conv.id}/message`, {
          content,
          ...(attachments ? { attachments } : {}),
        });
        assert.equal(post.status, 200);
        await donePromise;
        await fixture!.sessionFinalizers.waitForIdle();
        while (fixture!.activeStreams.has(conv.id)) await delay(20);
        const errFrame = frames.find(f => f.type === 'error');
        assert.equal(errFrame, undefined, errFrame ? `Native turn error: ${JSON.stringify(errFrame)}` : undefined);
        return frames;
      } finally {
        clearTimeout(timer);
        socket.close();
      }
    }

    async function downloadArtifactBytes(convId: string, filename: string): Promise<{ status: number; bytes: Buffer }> {
      const res = await fetch(`${fixture!.baseUrl}/api/chat/conversations/${convId}/files/${encodeURIComponent(filename)}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      return { status: res.status, bytes };
    }

    // Turn 1: Text-to-image generation via Antigravity's built-in image-generator subagent / generate_image (Nano Banana).
    const turn1Frames = await sendTurn(
      'Generate a minimalist flat cobalt-blue geometric prism icon centered on a clean white square background (1:1 aspect ratio) using your built-in image generation capability. Do not run shell commands or write code scripts. Reply with GENERATED_ONE once the image is ready.',
    );
    const turn1ImageGenTools = turn1Frames.filter(f => f.type === 'tool_activity' && f.tool === 'ImageGen');
    assert.ok(turn1ImageGenTools.length >= 1, 'Expected ImageGen tool_activity frame on Turn 1');
    results.imageGenToolProjected = true;

    const turn1Artifacts = turn1Frames.filter(f => f.type === 'artifact');
    assert.equal(turn1Artifacts.length, 1, 'Expected exactly 1 generated image artifact frame on Turn 1');
    const art1 = (turn1Artifacts[0] as any).artifact as { filename: string; mimeType?: string; kind?: string };
    assert.equal(art1.kind, 'image');
    const afterTurn1 = (await fixture.chatService.getConversation(conv.id))!;
    const msg1 = afterTurn1.messages.filter(m => m.role === 'assistant' && m.turn === 'final').at(-1)!;
    assert.equal(msg1.contentBlocks?.filter(b => b.type === 'artifact').length, 1);
    results.textToImageArtifactEmitted = true;

    const dl1 = await downloadArtifactBytes(conv.id, art1.filename);
    assert.equal(dl1.status, 200);
    assert.ok(sniffAntigravityImageMime(dl1.bytes, path.extname(art1.filename)), 'Expected valid image magic bytes on Turn 1');
    const img1 = await loadImage(dl1.bytes);
    assert.ok(img1.width >= 64 && img1.height >= 64, `Unexpected image dimensions: ${img1.width}x${img1.height}`);
    results.textToImageDimensions = `${img1.width}x${img1.height}`;
    results.textToImageDecodedValid = true;
    const sha1 = crypto.createHash('sha256').update(dl1.bytes).digest('hex');

    // Turn 2: Reference-image editing via ImagePaths + multi-turn brain baseline isolation!
    const refBytes = makeReferencePng();
    const refSha = crypto.createHash('sha256').update(refBytes).digest('hex');
    const uploadRes = await fixture.multipartRequest(
      'POST',
      `/api/chat/conversations/${conv.id}/upload`,
      'files',
      'reference_seed.png',
      'image/png',
      refBytes,
    );
    assert.equal(uploadRes.status, 200);
    const uploadedMeta = uploadRes.body.files[0] as { name: string; path: string };

    const turn2Frames = await sendTurn(
      `Edit the attached reference image (${uploadedMeta.path}) using your built-in image generation capability so the red circle becomes an emerald-green ring on a clean white square background. Do not run shell commands or write code scripts. Reply with GENERATED_TWO once the edited image is ready.\n\n[Uploaded files: ${uploadedMeta.path}]`,
      [{ name: uploadedMeta.name }],
    );
    const turn2Artifacts = turn2Frames.filter(f => f.type === 'artifact');
    assert.equal(turn2Artifacts.length, 1, 'Turn 2 must emit only the newly edited image and never re-emit Turn 1 brain files');
    results.priorTurnBrainIsolated = true;

    const art2 = (turn2Artifacts[0] as any).artifact as { filename: string; kind?: string };
    assert.notEqual(art2.filename, art1.filename);
    assert.equal(art2.kind, 'image');
    const dl2 = await downloadArtifactBytes(conv.id, art2.filename);
    assert.equal(dl2.status, 200);
    assert.ok(sniffAntigravityImageMime(dl2.bytes, path.extname(art2.filename)), 'Expected valid image magic bytes on Turn 2');
    const img2 = await loadImage(dl2.bytes);
    assert.ok(img2.width >= 64 && img2.height >= 64, `Unexpected edited image dimensions: ${img2.width}x${img2.height}`);
    const sha2 = crypto.createHash('sha256').update(dl2.bytes).digest('hex');
    assert.notEqual(sha2, sha1);
    assert.notEqual(sha2, refSha);
    results.editedImageDimensions = `${img2.width}x${img2.height}`;
    results.referenceImageEditVerified = true;

    const crossDl = await downloadArtifactBytes(otherConv.id, art1.filename);
    assert.equal(crossDl.status, 404);
    results.crossConversationIsolated = true;
  } catch (error) {
    failure = error;
  } finally {
    AntigravityAcpClient.prototype.request = origRequest;
    try {
      await adapter?.shutdown({ permanent: true });
      if (fixture) await destroyChatRouterEnv(fixture);
      await verifyAntigravityExecutable(cliPin);
      assert.ok(observedOwners.length > 0, 'Expected observed native agy owner processes');
      const remaining = await inspector.snapshot([...new Set(observedOwners.map(o => o.pid))]);
      const anySurvived = remaining.some(cur => !cur.zombie && observedOwners.some(old => old.pid === cur.pid && old.started === cur.started));
      results.observedProcessesGone = !anySurvived;
      results.cleanupVerified = Boolean(results.observedProcessesGone);
    } catch (cleanupErr) {
      failure ??= cleanupErr;
      results.cleanupVerified = false;
    }

    results.passed = Boolean(
      !failure
      && results.imageGenToolProjected
      && results.textToImageArtifactEmitted
      && results.textToImageDecodedValid
      && results.priorTurnBrainIsolated
      && results.referenceImageEditVerified
      && results.crossConversationIsolated
      && results.cleanupVerified,
    );

    const reportPath = path.join(root, 'compatibility-report.json');
    const report = antigravityImageGenReport(results, { helperSha256: helper.sha256, revision, dirty });
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2), { mode: 0o600 });
    if (failure) {
      await fs.writeFile(
        path.join(root, 'private-failure.log'),
        failure instanceof Error ? (failure.stack || failure.message) : String(failure),
        { mode: 0o600 },
      );
    }
    if (results.passed) {
      await fs.rm(workspace, { recursive: true, force: true });
    }
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} Antigravity ImageGen probe: ${reportPath}\n`);
    if (!results.passed) process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch(err => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
