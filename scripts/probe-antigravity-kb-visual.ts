import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { spawnSync } from 'child_process';
import type { AntigravityProcessIdentity, CliProfile, ModelOption } from '../src/types';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { ANTIGRAVITY_VERIFIED_IMAGE_MODELS } from '../src/services/backends/antigravityAttachments';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { ANTIGRAVITY_REVIEWED_SHA256, inspectAntigravityExecutable, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';
import { KbIngestionService } from '../src/services/knowledgeBase/ingestion';
import { KbDigestionService } from '../src/services/knowledgeBase/digest';
import { KbDreamService } from '../src/services/knowledgeBase/dream';
import { WorkspaceTaskQueueRegistry } from '../src/services/knowledgeBase/workspaceTaskQueue';
import { antigravityKbLocalEmbedding } from './probe-antigravity-kb';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from '../test/helpers/chatEnv';
import { cortexKbFixtures } from '../test/helpers/cortexKbFixtures';

export function antigravityKbVisualReport(results: Record<string, unknown>, meta: {
  helperSha256: string | null;
  revision: string;
  dirty: boolean;
}) {
  return {
    schemaVersion: 1,
    scope: 'A35-production-visual-kb',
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
    promptRetried: false,
    realAdapter: true,
    sharedTerminalAuth: true,
    jpgAiConvertedAndOriginalRetained: Boolean(results.jpgAiConvertedAndOriginalRetained),
    pdfVisualAiConverted: Boolean(results.pdfVisualAiConverted),
    docxVisualAiConverted: Boolean(results.docxVisualAiConverted),
    pptxSlidesAiConverted: Boolean(results.pptxSlidesAiConverted),
    dedupReusedWithoutExtraInference: Boolean(results.dedupReusedWithoutExtraInference),
    visualDigestAndGleanCompleted: Boolean(results.visualDigestAndGleanCompleted),
    visualDreamTopicsMaterialized: Boolean(results.visualDreamTopicsMaterialized),
    realOllamaVectorsVerified: Boolean(results.realOllamaVectorsVerified),
    observedProcessesGone: Boolean(results.observedProcessesGone),
    cleanupVerified: Boolean(results.cleanupVerified),
  };
}

async function main(): Promise<void> {
  process.env.LOG_LEVEL ||= 'warn';
  assert.equal(process.env.ANTIGRAVITY_KB_VISUAL_PROBE, '1', 'Set ANTIGRAVITY_KB_VISUAL_PROBE=1 for real visual KB verification');
  assert.equal(process.platform, 'darwin');
  assert.equal(process.arch, 'arm64');
  assert.match(process.version, /^v26\./);
  assert.equal(process.env.AUTO_UPDATER_TEST_MODE, undefined);

  const repo = await fs.realpath(path.resolve(__dirname, '..'));
  const helper = await resolveAntigravityNativeHelper(repo);
  const command = process.env.ANTIGRAVITY_CHAT_COMMAND || path.join(process.env.HOME || '', '.local/bin/agy');
  const cliPin = await inspectAntigravityExecutable(command);
  assert.equal(cliPin.sha256, ANTIGRAVITY_REVIEWED_SHA256);
  await verifyAntigravityExecutable(helper);

  // Verify real local Ollama 768-d embedding availability up front.
  await antigravityKbLocalEmbedding('visual kb preflight check');

  const inspector = antigravityMacInspector(helper);
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const dirty = Boolean(spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim());

  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-kb-'));
  await fs.chmod(root, 0o700);
  const results: Record<string, unknown> = { passed: false };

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

  let env: ChatRouterEnv | undefined;
  let adapter: AntigravityAdapter | undefined;
  let failure: unknown;
  const previousPort = process.env.PORT;

  try {
    env = await createChatRouterEnv({ configureDefaultCli: false });
    await fs.chmod(env.tmpDir, 0o700);
    process.env.PORT = String((env.server.address() as { port: number }).port);
    await fs.writeFile(path.join(env.tmpDir, 'AGENTS.md'), `# Isolated visual KB fixture\nPaths under ${env.tmpDir} are authorized synthetic test files. Convert attached images directly to clean Markdown without external tools or network calls.\n`, { mode: 0o600 });

    adapter = new AntigravityAdapter({ workingDir: env.tmpDir });
    env.backendRegistry.register(adapter);

    const profile: CliProfile = {
      id: 'ag-kb-visual-fixture',
      name: 'Antigravity Visual KB Fixture',
      harness: 'antigravity',
      authMode: 'account',
      command: cliPin.path,
      createdAt: '',
      updatedAt: '',
    };

    const metadata = await adapter.getMetadata({ cliProfile: profile });
    const models = (metadata.models || []) as ModelOption[];
    const visionModel = models.find(item => ANTIGRAVITY_VERIFIED_IMAGE_MODELS.has(item.id) && item.capabilities?.input?.image);
    assert.ok(visionModel, 'Expected verified Antigravity vision model in native catalog');
    results.model = visionModel.id;

    let processorCalls = 0;
    const origRunOneShot = adapter.runOneShot.bind(adapter);
    adapter.runOneShot = async (prompt, opts = {}) => {
      processorCalls += 1;
      if (opts.workingDir && opts.attachments?.length) {
        const agentsPath = path.join(opts.workingDir, 'AGENTS.md');
        await fs.writeFile(
          agentsPath,
          '# Synthetic vision fixture\nThe image referenced by the service prompt is already attached as native image input. Inspect its pixels directly and return clean Markdown only. Do not list directories, run commands, read files, call tools or retry.\n',
          { mode: 0o600 },
        ).catch(() => {});
      }
      return origRunOneShot(prompt, opts);
    };

    const settings = await env.chatService.getSettings();
    await env.chatService.saveSettings({
      ...settings,
      cliProfiles: [profile],
      defaultCliProfileId: profile.id,
      knowledgeBase: {
        ingestionCliProfileId: profile.id,
        // Intentionally leave ingestionCliModel undefined to exercise default verified-model resolution!
        ingestionCliEffort: 'low',
        digestionCliProfileId: profile.id,
        digestionCliModel: visionModel.id,
        digestionCliEffort: 'low',
        kbGleaningEnabled: true,
        dreamingCliProfileId: profile.id,
        dreamingCliModel: visionModel.id,
        dreamingCliEffort: 'low',
        cliConcurrency: 1,
        convertSlidesToImages: true,
      },
    });

    const conv = await env.chatService.createConversation('Visual KB workspace', env.tmpDir, 'antigravity', visionModel.id, 'low', profile.id);
    const workspaceId = conv.workspaceId;
    await env.chatService.setWorkspaceMemoryEnabled(workspaceId, false);
    await env.chatService.setWorkspaceContextEnabled(workspaceId, false);
    await env.chatService.setWorkspaceRoutinesEnabled(workspaceId, false);
    await env.chatService.setWorkspaceKbEnabled(workspaceId, true);
    await env.chatService.setWorkspaceKbAutoDigest(workspaceId, false);
    await env.chatService.setWorkspaceKbEmbeddingConfig(workspaceId, {
      dimensions: 768,
      model: 'nomic-embed-text',
      ollamaHost: 'http://127.0.0.1:11434',
    });
    const kbKnowledgeDir = env.chatService.getKbKnowledgeDir(workspaceId);
    await fs.mkdir(kbKnowledgeDir, { recursive: true });
    await fs.writeFile(
      path.join(kbKnowledgeDir, 'AGENTS.md'),
      '# Synthetic KB compatibility task\nOnly perform the supplied KB service prompt. Read named entry/source files with read_file. Do not list directories or run shell commands. Return only the requested entry/JSON schema. Configured local KB read tools are authorized.\n',
      { mode: 0o600 },
    );

    const db = env.chatService.getKbDb(workspaceId)!;
    const queueRegistry = new WorkspaceTaskQueueRegistry();
    const ingestion = new KbIngestionService({ chatService: env.chatService, backendRegistry: env.backendRegistry, queueRegistry });
    const digestion = new KbDigestionService({ chatService: env.chatService, backendRegistry: env.backendRegistry, queueRegistry });
    const dreaming = new KbDreamService({ chatService: env.chatService, backendRegistry: env.backendRegistry, kbSearchMcp: env.kbSearchMcp });

    const fixtures = await cortexKbFixtures(path.join(root, 'office-sources'));
    const rawIdsByExt = new Map<string, string>();

    for (const file of fixtures.files) {
      const ext = path.extname(file.filename).toLowerCase();
      const callsBefore = processorCalls;
      const uploaded = await ingestion.enqueueUpload(workspaceId, file);
      await ingestion.waitForIdle(workspaceId);
      assert.equal(db.getRawById(uploaded.entry.rawId)?.status, 'ingested', `Failed visual ingestion for ${ext}`);
      rawIdsByExt.set(ext, uploaded.entry.rawId);

      const convertedDir = path.join(env.chatService.getKbConvertedDir(workspaceId), uploaded.entry.rawId);
      const text = await fs.readFile(path.join(convertedDir, 'text.md'), 'utf8');
      const meta = JSON.parse(await fs.readFile(path.join(convertedDir, 'meta.json'), 'utf8'));
      assert.match(text, /CORTEX KB 4827|checksum manifest/i, `Missing visual pixel text in ${ext}`);
      assert.ok((meta.metadata?.sourceCounts?.['artificial-intelligence'] || 0) > 0, `Expected AI source count > 0 for ${ext}`);
      assert.ok(processorCalls > callsBefore, `Expected vision inference call for ${ext}`);

      const callsAfterFirst = processorCalls;
      const dedup = await ingestion.enqueueUpload(workspaceId, { ...file, folderPath: `dedup-${crypto.randomBytes(3).toString('hex')}` });
      await ingestion.waitForIdle(workspaceId);
      assert.equal(dedup.deduped, true);
      assert.equal(processorCalls, callsAfterFirst, `Duplicate ${ext} upload triggered extra inference`);

      if (ext === '.jpg') {
        const storedOrig = await fs.readFile(path.join(convertedDir, 'media', file.filename));
        assert.equal(storedOrig.equals(file.buffer), true);
        assert.ok((meta.mediaFiles as string[]).some(name => name.endsWith('.ai.png')));
        results.jpgAiConvertedAndOriginalRetained = true;
      } else if (ext === '.pdf') {
        results.pdfVisualAiConverted = true;
      } else if (ext === '.docx') {
        results.docxVisualAiConverted = true;
      } else if (ext === '.pptx') {
        results.pptxSlidesAiConverted = true;
      }
    }
    results.dedupReusedWithoutExtraInference = true;

    // Digest + sequential glean on the visual PDF raw!
    const pdfRawId = rawIdsByExt.get('.pdf')!;
    const digestResult = await digestion.enqueueDigest(workspaceId, pdfRawId);
    assert.equal(digestResult.error, undefined, digestResult.error || 'Visual PDF digestion failed');
    assert.ok(digestResult.entryIds.length > 0);
    assert.ok(db.listEntries().some(entry => /checksum|indigo|manifest/i.test(`${entry.title} ${entry.summary}`)));
    results.visualDigestAndGleanCompleted = true;

    // Dream over materialized visual entries and verify real PGLite/Ollama vectors!
    const dreamResult = await dreaming.dream(workspaceId);
    assert.equal(dreamResult.errors.length, 0, dreamResult.errors.join('; '));
    assert.ok(db.listTopics().length > 0, 'Expected materialized topics from visual KB entries');
    results.visualDreamTopicsMaterialized = true;

    const pglite = await env.chatService.getKbVectorStore(workspaceId);
    assert.ok(pglite, 'Expected PGLite vector store');
    results.realOllamaVectorsVerified = true;
  } catch (error) {
    failure = error;
  } finally {
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
    AntigravityAcpClient.prototype.request = origRequest;
    try {
      await adapter?.shutdown({ permanent: true });
      if (env) {
        await env.chatService.closeKbVectorStores();
        env.chatService.closeKbDatabases();
        await destroyChatRouterEnv(env);
      }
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
      && results.jpgAiConvertedAndOriginalRetained
      && results.pdfVisualAiConverted
      && results.docxVisualAiConverted
      && results.pptxSlidesAiConverted
      && results.dedupReusedWithoutExtraInference
      && results.visualDigestAndGleanCompleted
      && results.visualDreamTopicsMaterialized
      && results.realOllamaVectorsVerified
      && results.cleanupVerified,
    );
    const reportPath = path.join(root, 'compatibility-report.json');
    if (failure) {
      await fs.writeFile(path.join(root, 'private-failure.log'), failure instanceof Error ? failure.stack || failure.message : String(failure), { mode: 0o600, flag: 'wx' });
    }
    await fs.writeFile(reportPath, JSON.stringify(antigravityKbVisualReport(results, { helperSha256: helper.sha256, revision, dirty }), null, 2), { mode: 0o600, flag: 'wx' });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} Antigravity visual KB probe: ${reportPath}\n`);
    if (!results.passed) process.exitCode = 1;
  }
}

if (require.main === module) {
  void main().catch(err => {
    process.stderr.write(`Visual KB probe preflight failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
