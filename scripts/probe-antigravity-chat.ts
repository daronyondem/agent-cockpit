import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { spawnSync } from 'child_process';
import { setTimeout as delay } from 'timers/promises';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { CliProfile, AntigravityProcessIdentity } from '../src/types';
import type { ChatRouterEnv } from '../test/helpers/chatEnv';

export const ANTIGRAVITY_CHAT_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
export const ANTIGRAVITY_CHAT_COPY_COMMAND = '/bin/cat fixture-source.txt > fixture-copy.txt && /bin/cat fixture-copy.txt';
export const ANTIGRAVITY_CHAT_STOP_COMMAND = `/bin/sh -c 'printf AGY_STOP_STARTED > stop-started.txt; /bin/sleep 120; printf AGY_STOP_FINISHED > stop-finished.txt'`;

export function validateAntigravityChatProbe(env: NodeJS.ProcessEnv, platform: string, arch: string, nodeVersion: string): boolean {
  assert.equal(env.ANTIGRAVITY_CHAT_PROBE, '1', 'Set ANTIGRAVITY_CHAT_PROBE=1 for real saved-auth inference');
  assert.equal(platform, 'darwin', 'This probe targets macOS only');
  assert.equal(arch, 'arm64', 'This probe targets the reviewed arm64 build only');
  assert.match(nodeVersion, /^v26\./, 'Use the installed Node 26 runtime matching the native SQLite fixture');
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined, 'Updater test mode is not real-adapter acceptance');
  assert.ok(env.ANTIGRAVITY_CHAT_STOP_PROBE === undefined || env.ANTIGRAVITY_CHAT_STOP_PROBE === '1', 'Unknown Stop scope');
  return env.ANTIGRAVITY_CHAT_STOP_PROBE === '1';
}

/** Only an exact rendered command card grants a predefined synthetic action. */
export function antigravityChatPermission(frame: BrowserStreamFrame, command: string | undefined): string | undefined {
  if (frame.type !== 'tool_activity' || !frame.isQuestion) return;
  assert.ok(command, 'Unexpected native decision in a tool-free turn');
  assert.equal(frame.decisionBound, true);
  assert.equal(frame.tool, 'AskUserQuestion');
  assert.ok(typeof frame.id === 'string' && frame.id.length > 0, 'Missing rendered decision identity');
  assert.deepEqual(frame.questions, [{ question: `Allow this command once?\n${command}`,
    options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: false }], 'Native command differs from the predefined action');
  return frame.id;
}

export function assertAntigravityChatTurn(frames: BrowserStreamFrame[], stopped = false): void {
  assert.equal(frames.filter(frame => frame.type === 'done').length, 1, 'Missing/duplicate terminal boundary');
  const errors = frames.filter(frame => frame.type === 'error' && frame.terminal !== false);
  if (stopped) assert.ok(errors.some(frame => frame.type === 'error' && frame.source === 'abort'), 'Stop lacked an abort boundary');
  else {
    assert.equal(errors.length, 0, 'Native turn failed; do not resend it');
    assert.equal(frames.filter(frame => frame.type === 'usage').length, 1, 'Missing/duplicate final usage');
  }
  assert.ok(errors.every(frame => frame.type === 'error' && frame.source === 'abort'), 'Native transport/backend failed');
}

export interface AntigravityChatResults {
  stage: 'preflight' | 'fixture' | 'exact-text' | 'cold-resume' | 'read-write' | 'stop' | 'fresh-after-stop' | 'cleanup' | 'complete';
  passed: boolean;
  cleanupVerified: boolean;
  inferenceAttempts: number;
  exactText: boolean;
  coldResume: boolean;
  sameNativeSession: boolean;
  readWrite: boolean;
  renderedPermission: boolean;
  stopRequested: boolean;
  stoppedObservedProcesses: boolean;
  postStopMarkerAbsent: boolean;
  freshAfterStop: boolean;
}

/** No native text, frames, account details, paths or opaque IDs enter this report. */
export function antigravityChatReport(results: AntigravityChatResults, helperSha256: string | undefined) {
  if (results.passed) {
    assert.equal(results.stage, 'complete');
    assert.ok(results.cleanupVerified && results.exactText && results.coldResume && results.sameNativeSession
      && results.readWrite && results.renderedPermission, 'Incomplete native scope cannot pass');
    assert.equal(results.inferenceAttempts, results.stopRequested ? 5 : 3, 'Unexpected native attempt count');
    assert.ok(!results.stopRequested || results.stoppedObservedProcesses && results.postStopMarkerAbsent && results.freshAfterStop,
      'Incomplete Stop scope cannot pass');
    assert.match(helperSha256 || '', /^[a-f0-9]{64}$/, 'Missing verified packaged helper');
  }
  return { schemaVersion: 1, scope: 'in-process-http-ws-production-adapter', platform: process.platform, arch: process.arch,
    node: process.version, cliVersion: '1.5.9', executableSha256: ANTIGRAVITY_CHAT_SHA256, helperSha256,
    passed: results.passed, stage: results.stage, cleanupVerified: results.cleanupVerified, inferenceAttempts: results.inferenceAttempts,
    exactText: results.exactText, coldResume: results.coldResume, sameNativeSession: results.sameNativeSession,
    readWrite: results.readWrite, renderedPermission: results.renderedPermission, stopRequested: results.stopRequested,
    stoppedObservedProcesses: results.stoppedObservedProcesses, postStopMarkerAbsent: results.postStopMarkerAbsent,
    freshAfterStop: results.freshAfterStop, realAdapter: true, sharedTerminalAuth: true, promptRetried: false,
    browserCertified: false, memoryKbCertified: false, escapedChildContainmentCertified: false, accountIsolationCertified: false };
}

/** Preserve all fixture files if the native owner cannot prove draining. */
export async function cleanupAntigravityChatProbe(drainNative: () => Promise<void>, removeFixture: () => Promise<void>): Promise<void> {
  await drainNative();
  await removeFixture();
}

async function settleRoute(env: ChatRouterEnv, id: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (env.activeStreams.has(id)) {
    assert.ok(Date.now() < deadline, 'HTTP stream consumer did not release its owner');
    await delay(20);
  }
  await env.sessionFinalizers.waitForIdle();
  assert.equal((await env.streamJobs.listActive()).some(job => job.conversationId === id), false, 'Durable stream owner remained active');
}

async function main(): Promise<void> {
  const includeStop = validateAntigravityChatProbe(process.env, process.platform, process.arch, process.version);
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-chat-'));
  await fs.chmod(root, 0o700);
  const workspace = path.join(root, 'workspace');
  await fs.mkdir(workspace, { mode: 0o700 });
  const previousTmp = process.env.TMPDIR, previousPort = process.env.PORT;
  process.env.TMPDIR = root;
  const results: AntigravityChatResults = { stage: 'preflight', passed: false, cleanupVerified: false, inferenceAttempts: 0,
    exactText: false, coldResume: false, sameNativeSession: false, readWrite: false, renderedPermission: false,
    stopRequested: includeStop, stoppedObservedProcesses: false, postStopMarkerAbsent: false, freshAfterStop: false };
  let env: ChatRouterEnv | undefined;
  let adapter: import('../src/services/backends/antigravity').AntigravityAdapter | undefined;
  let helperSha256: string | undefined;
  let executableSha256: string | undefined;
  let failureMessage: string | undefined;
  try {
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');
    const profile: CliProfile = { id: 'antigravity-native-chat-fixture', name: 'Synthetic native chat fixture', harness: 'antigravity',
      authMode: 'account', command: process.env.ANTIGRAVITY_CHAT_COMMAND || process.env.ANTIGRAVITY_PROBE_COMMAND, createdAt: '', updatedAt: '' };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-chat-probe' });
    executableSha256 = candidate.executable.sha256;
    const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '..'));
    helperSha256 = helper.sha256;
    // Capture the retained executable rather than following an activation change on a later turn.
    profile.command = candidate.command;
    await verifyAntigravityExecutable(candidate.executable);
    await verifyAntigravityExecutable(helper);
    const inspector = antigravityMacInspector(helper);
    results.stage = 'fixture';
    const { createChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
    const { AntigravityAdapter } = require('../src/services/backends/antigravity') as typeof import('../src/services/backends/antigravity');
    env = await createChatRouterEnv({ configureDefaultCli: false });
    await fs.chmod(env.tmpDir, 0o700);
    process.env.PORT = String((env.server.address() as { port: number }).port);
    adapter = new AntigravityAdapter({ workingDir: workspace });
    env.backendRegistry.register(adapter);
    const fixture = env;
    const settings = await fixture.chatService.getSettings();
    await fixture.chatService.saveSettings({ ...settings, cliProfiles: [profile], defaultBackend: 'antigravity', defaultCliProfileId: profile.id });
    const conv = await fixture.chatService.createConversation('Synthetic native chat fixture', workspace, 'antigravity', undefined, undefined, profile.id);
    assert.equal(conv.backend, 'antigravity'); assert.equal(conv.cliProfileId, profile.id);
    await fixture.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, false);
    await fixture.chatService.setWorkspaceKbEnabled(conv.workspaceId, false);
    await fixture.chatService.setWorkspaceContextEnabled(conv.workspaceId, false);
    await fixture.chatService.setWorkspaceRoutinesEnabled(conv.workspaceId, false);
    await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Synthetic compatibility fixture\nOnly perform the exact requested action in this temporary workspace. No web, external connectors, MCP, Memory, KB, agents, login, settings, installation, updates, publishing or scheduling. Never read paths outside this workspace. Never retry a failed action.\n', { mode: 0o600 });

    async function send(content: string, command?: string, observeStop?: () => Promise<void>) {
      fixture.wsFns.clearBuffer(conv.id);
      const socket = await fixture.connectWs(conv.id);
      const reading = fixture.readWsEvents(socket, 180_000);
      let decisionFailure: unknown;
      let retiring: Promise<unknown> | undefined;
      const failDecision = (error: unknown) => {
        decisionFailure = error;
        retiring ??= fixture.request('POST', `/api/chat/conversations/${conv.id}/abort`).catch(() => {});
      };
      const answers: Promise<void>[] = [];
      const answered = new Set<string>();
      socket.on('message', data => {
        try {
          const frame = JSON.parse(String(data)) as BrowserStreamFrame;
          const decisionId = antigravityChatPermission(frame, command);
          if (decisionId) {
            assert.equal(answered.size, 0, 'A turn requested repeated permission');
            answered.add(decisionId);
            const answer = fixture.request('POST', `/api/chat/conversations/${conv.id}/input`, { text: 'Allow', streamActive: true, decisionId })
              .then(response => { assert.equal(response.status, 200, 'Rendered permission was not accepted'); });
            answers.push(answer);
            void answer.catch(failDecision);
          } else if (frame.type === 'tool_activity') {
            assert.ok(command && frame.tool === 'Bash' && frame.description === command, 'Unexpected tool outside the predefined action');
          }
        } catch (error) { failDecision(error); }
      });
      try {
        results.inferenceAttempts++;
        const admission = await fixture.request('POST', `/api/chat/conversations/${conv.id}/message`, { content });
        assert.equal(admission.status, 200, 'Native message admission failed; do not retry');
        await observeStop?.();
        const frames = await reading as BrowserStreamFrame[];
        await Promise.all(answers);
        if (decisionFailure) throw decisionFailure;
        assertAntigravityChatTurn(frames, Boolean(observeStop));
        if (command) assert.equal(answered.size, 1, 'Native exact-command permission was not rendered');
        if (answered.size) results.renderedPermission = true;
        await settleRoute(fixture, conv.id);
        return frames;
      } finally {
        socket.close();
        // A failed admission/observer must not leave the helper's three-minute timer behind.
        await reading;
        await retiring;
      }
    }
    async function latestAnswer(): Promise<string> {
      const saved = await fixture.chatService.getConversation(conv.id);
      assert.ok(saved);
      return saved.messages.filter(message => message.role === 'assistant' && message.turn === 'final').at(-1)?.content.trim() || '';
    }

    results.stage = 'exact-text';
    const nonce = `AGY_CHAT_${crypto.randomBytes(12).toString('hex')}`;
    await send(`Remember this synthetic conversation code for a later turn: ${nonce}. Reply with exactly ${nonce} and nothing else. Do not call tools.`);
    assert.equal(await latestAnswer(), nonce);
    results.exactText = true;
    const nativeId = (await fixture.chatService.getConversation(conv.id))!.externalSessionId;
    assert.ok(nativeId, 'Application did not persist the native session identity');

    results.stage = 'cold-resume';
    await adapter.shutdown();
    await send('Reply with only the synthetic conversation code I asked you to remember earlier. Do not call tools.');
    assert.equal(await latestAnswer(), nonce);
    assert.equal((await fixture.chatService.getConversation(conv.id))!.externalSessionId, nativeId);
    results.coldResume = true; results.sameNativeSession = true;

    results.stage = 'read-write';
    const fileNonce = `AGY_FILE_${crypto.randomBytes(12).toString('hex')}`;
    await fs.writeFile(path.join(workspace, 'fixture-source.txt'), fileNonce + '\n', { mode: 0o600 });
    await send(`Use run_command once to run exactly: ${ANTIGRAVITY_CHAT_COPY_COMMAND}. This reads and copies only synthetic fixture data in the current directory. Reply only with the code read from the file. Do not use other tools, change the command, access any other files or retry.`, ANTIGRAVITY_CHAT_COPY_COMMAND);
    const copied = await fs.lstat(path.join(workspace, 'fixture-copy.txt'));
    assert.equal(copied.isFile() && !copied.isSymbolicLink(), true);
    assert.equal(await fs.readFile(path.join(workspace, 'fixture-copy.txt'), 'utf8'), fileNonce + '\n');
    assert.equal(await latestAnswer(), fileNonce);
    results.readWrite = true;

    if (includeStop) {
      results.stage = 'stop';
      let observed: AntigravityProcessIdentity[] = [];
      await send(`Use run_command once with WaitMsBeforeAsync=30000 to run exactly: ${ANTIGRAVITY_CHAT_STOP_COMMAND}. The client will Stop after observing the start marker. Do not call command_status, use other tools, change the command or retry.`, ANTIGRAVITY_CHAT_STOP_COMMAND, async () => {
        const deadline = Date.now() + 30_000;
        let rootPid: number | undefined;
        while (!observed.length) {
          assert.ok(Date.now() < deadline, 'Sleep execution was not observed before Stop');
          const jobs = await fixture.streamJobs.listActive();
          rootPid = jobs.find(job => job.conversationId === conv.id)?.runtime?.processId || undefined;
          let started = false;
          try { started = await fs.readFile(path.join(workspace, 'stop-started.txt'), 'utf8') === 'AGY_STOP_STARTED'; }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
          if (started && rootPid) {
            const snapshot = await inspector.snapshot([rootPid]);
            const rootIdentity = snapshot.find(item => item.pid === rootPid && !item.zombie);
            if (rootIdentity) {
              const owned = new Set([rootPid]);
              let previousSize: number;
              do {
                previousSize = owned.size;
                for (const item of snapshot) if (owned.has(item.parent)) owned.add(item.pid);
              } while (owned.size !== previousSize);
              const descendants = snapshot.filter(item => owned.has(item.pid) && item.pid !== rootPid && !item.zombie);
              if (descendants.length) observed = [rootIdentity, ...descendants];
            }
          }
          if (!observed.length) await delay(50);
        }
        const response = await fixture.request('POST', `/api/chat/conversations/${conv.id}/abort`);
        assert.equal(response.status, 200); assert.equal(response.body.aborted, true);
        const after = await inspector.snapshot(observed.map(item => item.pid));
        assert.equal(after.some(current => !current.zombie && observed.some(item => current.pid === item.pid && current.started === item.started)), false, 'Observed native process survived Stop');
        results.stoppedObservedProcesses = true;
        await assert.rejects(fs.access(path.join(workspace, 'stop-finished.txt')), { code: 'ENOENT' });
        results.postStopMarkerAbsent = true;
      });
      results.stage = 'fresh-after-stop';
      const fresh = `AGY_FRESH_${crypto.randomBytes(12).toString('hex')}`;
      await send(`Reply exactly ${fresh} and nothing else. Do not call tools or continue the interrupted command.`);
      assert.equal(await latestAnswer(), fresh);
      await assert.rejects(fs.access(path.join(workspace, 'stop-finished.txt')), { code: 'ENOENT' });
      results.freshAfterStop = true;
    }
    await verifyAntigravityExecutable(candidate.executable);
    await verifyAntigravityExecutable(helper);
    results.passed = true;
  } catch (error) {
    results.passed = false;
    failureMessage = error instanceof Error ? error.message : 'unknown local failure';
  } finally {
    if (results.passed) results.stage = 'cleanup';
    if (!results.cleanupVerified) {
      try {
        await cleanupAntigravityChatProbe(async () => { await adapter?.shutdown({ permanent: true }); }, async () => {
          if (env) {
            const { destroyChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
            await destroyChatRouterEnv(env); env = undefined;
          }
          await fs.rm(workspace, { recursive: true, force: true });
        });
        results.cleanupVerified = true;
        if (results.passed) results.stage = 'complete';
      } catch {
        // Failed drains are retained barriers, not permission to remove scratch or retry native work.
        results.passed = false;
        env?.wsShutdown();
        env?.server.close();
      }
    }
    if (previousTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previousTmp;
    if (previousPort === undefined) delete process.env.PORT; else process.env.PORT = previousPort;
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).stdout.trim();
    if (failureMessage) await fs.writeFile(path.join(root, 'private-failure.log'), failureMessage, { mode: 0o600 });
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify({ ...antigravityChatReport(results, helperSha256),
      ...(executableSha256 ? { executableSha256 } : {}),
      revision: /^[a-f0-9]{40}$/.test(revision) ? revision : null }, null, 2), { mode: 0o600 });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} isolated native chat probe. Private sanitized report: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Native cleanup is unproved; retained scratch must not be deleted or reused.\n');
    if (!results.passed) process.exitCode = 1;
  }
}

if (require.main === module) void main().catch(() => { process.stderr.write('Antigravity chat probe preflight failed.\n'); process.exitCode = 1; });
