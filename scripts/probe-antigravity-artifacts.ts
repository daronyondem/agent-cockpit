import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { spawnSync } from 'child_process';
import { setTimeout as delay } from 'timers/promises';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { AntigravityProcessIdentity, CliProfile } from '../src/types';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { ANTIGRAVITY_REVIEWED_SHA256, inspectAntigravityExecutable, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';
import { antigravityChatPermission, assertAntigravityChatTurn } from './probe-antigravity-chat';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from '../test/helpers/chatEnv';

export function antigravityArtifactsReport(results: Record<string, unknown>, meta: {
  helperSha256: string | null;
  revision: string;
  dirty: boolean;
}) {
  return {
    schemaVersion: 1,
    scope: 'A41-native-explicit-artifacts',
    cliVersion: '1.5.9',
    executableSha256: ANTIGRAVITY_REVIEWED_SHA256,
    helperSha256: meta.helperSha256,
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    revision: /^[a-f0-9]{40}$/.test(meta.revision) ? meta.revision : null,
    dirty: meta.dirty,
    passed: Boolean(results.passed),
    inferenceAttempts: Number(results.inferenceAttempts || 0),
    promptRetried: false,
    realAdapter: true,
    sharedTerminalAuth: true,
    noToolMarkerIgnoredWithoutArtifact: Boolean(results.noToolMarkerIgnoredWithoutArtifact),
    renderedPermissionVerified: Boolean(results.renderedPermissionVerified),
    explicitArtifactDeliveredAndStripped: Boolean(results.explicitArtifactDeliveredAndStripped),
    authenticatedDownloadExactBytes: Boolean(results.authenticatedDownloadExactBytes),
    crossConversationIsolated: Boolean(results.crossConversationIsolated),
    observedProcessesGone: Boolean(results.observedProcessesGone),
    cleanupVerified: Boolean(results.cleanupVerified),
  };
}

async function settleConversation(fixture: ChatRouterEnv, convId: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while ((await fixture.streamJobs.listActive()).some(job => job.conversationId === convId)) {
    assert.ok(Date.now() < deadline, 'Conversation stream job did not settle');
    await delay(25);
  }
}

async function main(): Promise<void> {
  assert.equal(process.env.ANTIGRAVITY_ARTIFACTS_PROBE, '1', 'Set ANTIGRAVITY_ARTIFACTS_PROBE=1 for native artifact verification');
  assert.equal(process.platform, 'darwin');
  assert.equal(process.arch, 'arm64');
  assert.equal(process.env.AUTO_UPDATER_TEST_MODE, undefined);

  const repo = await fs.realpath(path.resolve(__dirname, '..'));
  const helper = await resolveAntigravityNativeHelper(repo);
  const command = process.env.ANTIGRAVITY_CHAT_COMMAND || path.join(process.env.HOME || '', '.local/bin/agy');
  const cliPin = await inspectAntigravityExecutable(command);
  assert.equal(cliPin.sha256, ANTIGRAVITY_REVIEWED_SHA256);
  await verifyAntigravityExecutable(helper);

  const inspector = antigravityMacInspector(helper);
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const dirty = Boolean(spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim());

  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-artifacts-'));
  await fs.chmod(root, 0o700);
  const workspace = path.join(root, 'workspace');
  await fs.mkdir(workspace, { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Synthetic artifact fixture\nFollow the user instructions literally in this isolated scratch workspace.\n', { mode: 0o600 });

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
      id: 'ag-artifacts-fixture',
      name: 'Antigravity Artifacts Fixture',
      harness: 'antigravity',
      authMode: 'account',
      command: cliPin.path,
      createdAt: '',
      updatedAt: '',
    };
    const settings = await fixture.chatService.getSettings();
    await fixture.chatService.saveSettings({ ...settings, cliProfiles: [profile] });

    const metaRes = await fixture.request('GET', `/api/chat/cli-profiles/${profile.id}/metadata`);
    assert.equal(metaRes.status, 200);
    const models = ((metaRes.body as any)?.backend?.models || []) as Array<{ id: string; default?: boolean; supportedEffortLevels?: string[] }>;
    const selectedModel = models.find(item => item.default && item.supportedEffortLevels?.length) || models[0];
    assert.ok(selectedModel?.id, 'Expected native model in catalog');
    const effort = selectedModel.supportedEffortLevels?.includes('low') ? 'low' : undefined;

    const conv = await fixture.chatService.createConversation('Artifact probe', workspace, 'antigravity', selectedModel.id, effort as any, profile.id);
    const otherConv = await fixture.chatService.createConversation('Other conv', workspace, 'antigravity', selectedModel.id, effort as any, profile.id);

    async function sendTurn(prompt: string, expectedCommand?: string): Promise<BrowserStreamFrame[]> {
      fixture!.wsFns.clearBuffer(conv.id);
      const socket = await fixture!.connectWs(conv.id);
      const done = fixture!.readWsEvents(socket, 180_000);
      const answered = new Set<string>();
      const answers: Promise<void>[] = [];
      let decisionError: unknown;
      socket.on('message', raw => {
        try {
          const frame = JSON.parse(String(raw)) as BrowserStreamFrame;
          const id = antigravityChatPermission(frame, expectedCommand);
          if (id) {
            assert.equal(answered.size, 0, 'Unexpected repeated permission');
            answered.add(id);
            const p = fixture!.request('POST', `/api/chat/conversations/${conv.id}/input`, {
              text: 'Allow',
              streamActive: true,
              decisionId: id,
            }).then(res => { assert.equal(res.status, 200); });
            answers.push(p);
            void p.catch(err => { decisionError ??= err; });
          }
        } catch (err) {
          decisionError ??= err;
        }
      });
      try {
        results.inferenceAttempts = Number(results.inferenceAttempts) + 1;
        const post = await fixture!.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: prompt });
        assert.equal(post.status, 200);
        const frames = await done as BrowserStreamFrame[];
        await Promise.all(answers);
        if (decisionError) throw decisionError;
        assertAntigravityChatTurn(frames, false);
        if (expectedCommand) {
          assert.equal(answered.size, 1);
          results.renderedPermissionVerified = true;
        }
        await settleConversation(fixture!, conv.id);
        return frames;
      } finally {
        socket.close();
        await done.catch(() => {});
      }
    }

    // Turn 1: No-tool FILE_DELIVERY marker must be stripped and NEVER exfiltrate a pre-existing file.
    const preexistingPath = path.join(workspace, 'preexisting.csv');
    await fs.writeFile(preexistingPath, 'secret\nDO_NOT_DELIVER\n', { mode: 0o600 });
    const turn1Frames = await sendTurn(
      `Do NOT call any tools. Output these exact two lines and nothing else:\nNO_TOOL_OK\n<!-- FILE_DELIVERY:${preexistingPath} -->`,
    );
    assert.equal(turn1Frames.some(frame => frame.type === 'artifact'), false);
    const afterTurn1 = (await fixture.chatService.getConversation(conv.id))!;
    const msg1 = afterTurn1.messages.filter(m => m.role === 'assistant' && m.turn === 'final').at(-1)!;
    assert.equal(msg1.content.trim(), 'NO_TOOL_OK');
    assert.equal(Boolean(msg1.contentBlocks?.some(b => b.type === 'artifact')), false);
    results.noToolMarkerIgnoredWithoutArtifact = true;

    // Turn 2: Tool-created deliverable + explicit FILE_DELIVERY marker -> ArtifactStore + download route.
    const nonce = `AGY_ART_${crypto.randomBytes(8).toString('hex')}`;
    const expectedCsv = `id,code\n1,${nonce}\n`;
    const deliverablePath = path.join(workspace, 'deliverable.csv');
    const createCmd = `/usr/bin/printf 'id,code\\n1,${nonce}\\n' > deliverable.csv`;
    const turn2Frames = await sendTurn(
      `Use run_command once to run exactly: ${createCmd}. Do not run other commands or tools. After the command succeeds, reply with exactly two lines:\nDELIVERED ${nonce}\n<!-- FILE_DELIVERY:${deliverablePath} -->`,
      createCmd,
    );
    const artifactFrames = turn2Frames.filter(frame => frame.type === 'artifact');
    assert.equal(artifactFrames.length, 1);
    const artifact = (artifactFrames[0] as any).artifact as { filename: string; mimeType?: string };
    assert.equal(artifact.filename, 'deliverable.csv');

    const afterTurn2 = (await fixture.chatService.getConversation(conv.id))!;
    const msg2 = afterTurn2.messages.filter(m => m.role === 'assistant' && m.turn === 'final').at(-1)!;
    assert.equal(msg2.content.trim(), `DELIVERED ${nonce}`);
    assert.equal(msg2.content.includes('FILE_DELIVERY'), false);
    assert.equal(msg2.contentBlocks?.filter(b => b.type === 'artifact').length, 1);
    results.explicitArtifactDeliveredAndStripped = true;

    const dlRes = await fixture.request('GET', `/api/chat/conversations/${conv.id}/files/${encodeURIComponent(artifact.filename)}?mode=download`);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.body, expectedCsv);
    results.authenticatedDownloadExactBytes = true;

    const crossRes = await fixture.request('GET', `/api/chat/conversations/${otherConv.id}/files/${encodeURIComponent(artifact.filename)}?mode=download`);
    assert.equal(crossRes.status, 404);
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
      && results.noToolMarkerIgnoredWithoutArtifact
      && results.renderedPermissionVerified
      && results.explicitArtifactDeliveredAndStripped
      && results.authenticatedDownloadExactBytes
      && results.crossConversationIsolated
      && results.cleanupVerified,
    );
    const reportPath = path.join(root, 'compatibility-report.json');
    if (failure) {
      await fs.writeFile(path.join(root, 'private-failure.log'), failure instanceof Error ? failure.stack || failure.message : String(failure), { mode: 0o600, flag: 'wx' });
    }
    await fs.writeFile(reportPath, JSON.stringify(antigravityArtifactsReport(results, { helperSha256: helper.sha256, revision, dirty }), null, 2), { mode: 0o600, flag: 'wx' });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} Antigravity artifacts probe: ${reportPath}\n`);
    if (!results.passed) process.exitCode = 1;
  }
}

if (require.main === module) {
  void main().catch(() => {
    process.stderr.write('Antigravity artifacts probe preflight failed.\n');
    process.exitCode = 1;
  });
}
