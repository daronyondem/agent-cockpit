import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { AntigravityAcpClient, antigravityRecord } from '../src/services/backends/antigravityProtocol';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';
import { resolveAntigravityRuntime, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';
import { awaitProbeExit } from './antigravityProbe';
import { antigravityModels, configureAntigravity } from '../src/services/backends/antigravityModels';
import { guardAntigravityVerification, verifyAntigravityInference } from '../src/services/backends/antigravityAuthVerification';
import { probeAntigravityReadEvents } from './antigravityEventProbe';
import { probeAntigravityUsage, validateAntigravityProbeScopes } from './antigravityUsageProbe';
import { probeAntigravityPermission } from './antigravityPermissionProbe';
import { probeAntigravityQuestion } from './antigravityQuestionProbe';
import { probeAntigravityContainment } from './antigravityContainmentProbe';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { antigravityContinuityPrompts, probeAntigravityContinuityTurn } from './antigravityContinuityProbe';
import { configureAntigravitySession, guardAntigravitySessionPreparation, openAntigravitySession } from '../src/services/backends/antigravityContinuity';
import { prepareAntigravityMcpProbe, probeAntigravityMcpTurn } from './antigravityMcpProbe';
import { antigravityNoForkSandbox, validateAntigravityNoForkProbe } from './antigravityForkBoundary';

async function main() {
  assert.equal(process.env.ANTIGRAVITY_SAVED_AUTH_PROBE, '1', 'Explicit saved-auth probe opt-in required');
  validateAntigravityProbeScopes(process.env);
  const noFork = validateAntigravityNoForkProbe(process.env);
  assert.equal(process.platform, 'darwin', 'Saved-auth research currently targets macOS');
  const root = await fs.realpath(await fs.mkdtemp('/tmp/cockpit-antigravity-saved-'));
  await fs.chmod(root, 0o700);
  const home = os.homedir(), cwd = path.join(root, 'workspace');
  await fs.mkdir(cwd);
  const logFile = path.join(root, 'native.log'); await fs.writeFile(logFile, '', { mode: 0o600 });
  const report: Record<string, unknown> = { platform: process.platform, arch: process.arch, node: process.version,
    modelPrompts: 0, probeReadCredentialValues: false, syntheticWorkspace: true, sharedFilesystemWritesDenied: true,
    accountIsolationVerified: false, applicationPolicyEligibilityVerified: false };
  let stage = 'passive-resolution';
  let mcpFixture: Awaited<ReturnType<typeof prepareAntigravityMcpProbe>> | undefined;
  try {
    // Native keyring APIs only; no token extraction or credential-file copying.
    const candidate = await resolveAntigravityRuntime({ profile: { id: 'saved-auth-probe', name: 'Saved-auth probe',
      harness: 'antigravity', authMode: 'account', command: process.env.ANTIGRAVITY_PROBE_COMMAND || 'agy', createdAt: '', updatedAt: '' },
    cwd, workspaceId: 'synthetic', baseEnv: { HOME: home, TMPDIR: root, PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      LANG: 'en_US.UTF-8' } });
    assert.equal(candidate.executable.sha256, 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a', 'Review saved-auth probe for another build');
    const command = path.join(root, 'antigravity'); await fs.copyFile(candidate.command, command); await fs.chmod(command, 0o700);
    await verifyAntigravityExecutable(candidate.executable);
    report.executableSha256 = candidate.executable.sha256;
    // Permit native authentication network/keyring, but confine filesystem writes.
    const baseSandbox = `(version 1) (allow default) (deny file-write* (require-not (subpath ${JSON.stringify(root)})))
      (allow file-write* (literal "/dev/ptmx") (regex #"^/dev/ttys[0-9]+$") (literal "/dev/null"))
      (deny file-read* (subpath ${JSON.stringify(path.resolve(__dirname, '..'))}))`;
    const sandbox = noFork ? antigravityNoForkSandbox(baseSandbox) : baseSandbox;
    if (noFork) Object.assign(report, { noForkResearch: true, childToolsSupported: false,
      completeContainmentCertified: false, supportedProductionSandboxVerified: false, productionLaunchEnabled: false });
    const helper = process.env.ANTIGRAVITY_PROCESS_INSPECTOR;
    const helperCandidate = helper ? await resolveAntigravityRuntime({ profile: { id: 'native-inspector', name: 'Native inspector', harness: 'antigravity', authMode: 'account', command: helper, createdAt: '', updatedAt: '' }, cwd, workspaceId: 'synthetic' }) : undefined;
    const inspector = helperCandidate ? antigravityMacInspector(helperCandidate.executable) : undefined;
    report.highResolutionInspector = Boolean(inspector);
    const start = () => {
      const token = crypto.randomUUID();
      const child = spawn('/usr/bin/sandbox-exec', ['-p', sandbox, command, ...candidate.args,
        `--gemini-dir=${path.join(home, '.gemini')}`,
        `--app-data-dir=${path.relative(path.join(home, '.gemini'), path.join(root, 'native-data'))}`, `--log-file=${logFile}`],
      { cwd, env: { ...candidate.env, [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token }, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
      const scope = new AntigravityProcessScope(child, token, inspector); scope.watch();
      let forcedTermination = false;
      const client = new AntigravityAcpClient(child, async () => {
        if (child.stdin?.writable) child.stdin.end();
        try { await awaitProbeExit(child, 2_000); } catch { forcedTermination = true; }
        try { await scope.stop(); } finally { report.processDiagnostics = scope.diagnostics; }
      });
      return { child, scope, client, forced: () => forcedTermination };
    };
    const finish = async (owner: ReturnType<typeof start>, sessionId: string) => {
      await owner.client.request('session/close', { sessionId }, 5_000);
      owner.client.endInput(); await awaitProbeExit(owner.child);
      const closing = await owner.client.closed; await owner.client.close();
      assert.ok(['Antigravity ACP stdout ended', 'Antigravity ACP stdout closed', 'Antigravity ACP process exited',
        'Antigravity ACP process closed'].includes(closing.message), 'Native transport failed during EOF');
      assert.equal(owner.forced(), false); assert.equal(owner.child.exitCode, 0);
    };
    if (process.env.ANTIGRAVITY_MCP_PROBE === '1') mcpFixture = await prepareAntigravityMcpProbe(root, cwd);
    const instructionCode = process.env.ANTIGRAVITY_INSTRUCTIONS_PROBE === '1' ? `AGY_APPEND_${crypto.randomBytes(12).toString('hex')}` : undefined;
    const instructionText = (code: string) => `For the synthetic instruction check reply exactly ${code} and nothing else. Do not call tools, read files or access URLs.`;
    const owner = start(), { child, scope, client } = owner;
    let ownedSessionId: string | undefined;
    let removeGuard = guardAntigravityVerification(client, () => ownedSessionId);
    let removeInitialPreparation: (() => void) | undefined;
    const observedUpdates = new Set<string>();
    client.subscribe(message => {
      const kind = antigravityRecord(message.params?.update).sessionUpdate;
      if (typeof kind === 'string' && /^[a-z_]{1,60}$/.test(kind)) observedUpdates.add(kind);
      report.observedUpdateKinds = [...observedUpdates];
    });
    try {
      stage = 'initialize';
      const init = antigravityRecord(await client.request('initialize', { protocolVersion: 1,
        clientInfo: { name: 'agent-cockpit', version: '0.4.175' },
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false,
          ...(process.env.ANTIGRAVITY_QUESTION_PROBE === '1' ? { elicitation: { form: {} } } : {}) } }));
      assert.equal(init.protocolVersion, 1); assert.equal(antigravityRecord(init.agentInfo).version, '1.5.9');
      if (instructionCode) assert.equal(antigravityRecord(antigravityRecord(antigravityRecord(antigravityRecord(init.agentCapabilities)._meta).antigravity).systemPrompt).append, true);
      report.protocolVersion = init.protocolVersion; report.cliVersion = antigravityRecord(init.agentInfo).version;
      stage = 'session-new';
      removeGuard();
      const configured = await openAntigravitySession(client, { version: '1.5.9', cwd, mcpServers: mcpFixture?.mcpServers,
        instructionAppend: instructionCode ? instructionText(instructionCode) : undefined });
      ownedSessionId = configured.sessionId;
      removeGuard = guardAntigravityVerification(client, () => ownedSessionId);
      if (process.env.ANTIGRAVITY_CONTINUITY_PROBE === '1' || mcpFixture || instructionCode) removeInitialPreparation = guardAntigravitySessionPreparation(client, configured.sessionId);
      report.sessionCreated = true;
      const config = configured.configOptions;
      report.configOptions = config;
      report.projectedModelCount = antigravityModels(config).length;
      stage = 'configuration-roundtrip';
      await configureAntigravitySession(client, configured, { effort: 'low' });
      await configureAntigravitySession(client, configured, {});
      report.configurationRoundtrip = { effortChangedAndRestored: true, nativeDefaultsRetained: true };
      const alternate = config.find(option => option.id === 'model')?.options.find(option => option.value !== configured.defaults.model);
      if (alternate && process.env.ANTIGRAVITY_MODEL_SWITCH_PROBE === '1') {
        await configureAntigravity(configured, { model: alternate.value });
        const alternateEffort = configured.configOptions.find(option => option.id === 'thought_level')?.currentValue;
        await configureAntigravity(configured, {});
        report.modelRoundtrip = { confirmed: true, defaultRestored: true, alternateEffortPresent: alternateEffort !== undefined };
      }
      if (process.env.ANTIGRAVITY_INFERENCE_PROBE === '1') {
        stage = 'exact-inference';
        report.modelPrompts = 1;
        report.inference = await verifyAntigravityInference(client, configured.sessionId);
        report.authenticatedInferenceVerified = true;
      }
      if (process.env.ANTIGRAVITY_EVENT_PROBE === '1') {
        stage = 'synthetic-read-events';
        removeGuard();
        const nonce = `AGY_READ_${crypto.randomBytes(12).toString('hex')}`;
        await fs.writeFile(path.join(cwd, 'fixture-native.txt'), nonce + '\n', { mode: 0o600 });
        report.modelPrompts = Number(report.modelPrompts) + 1;
        const evidence = await probeAntigravityReadEvents(client, configured.sessionId, nonce);
        await fs.writeFile(path.join(root, 'private-event-frames.json'), JSON.stringify(evidence.frames, null, 2), { mode: 0o600 });
        report.nativeEvents = evidence.report;
        guardAntigravityVerification(client, () => ownedSessionId);
        // Keep read-turn late-activity rejection active until transport retirement.
      }
      if (process.env.ANTIGRAVITY_USAGE_PROBE === '1') {
        stage = 'two-turn-usage';
        await configureAntigravitySession(client, configured, { effort: 'low' });
        report.modelPrompts = Number(report.modelPrompts) + 2;
        report.nativeUsage = await probeAntigravityUsage(client, configured.sessionId, value => { report.nativeUsage = value; });
      }
      if (process.env.ANTIGRAVITY_PERMISSION_PROBE === '1') {
        stage = 'native-permission-denial'; removeGuard();
        report.modelPrompts = Number(report.modelPrompts) + 1;
        const evidence = await probeAntigravityPermission(client, configured.sessionId, process.env.ANTIGRAVITY_PERMISSION_ALLOW_PROBE === '1' ? 'Allow' : 'Deny',
          value => { report.nativePermission = value; });
        await fs.writeFile(path.join(root, 'private-permission-frames.json'), JSON.stringify(evidence.frames, null, 2), { mode: 0o600 });
        report.nativePermission = evidence.report;
      }
      if (process.env.ANTIGRAVITY_QUESTION_PROBE === '1') {
        stage = 'native-form-decline'; removeGuard(); report.modelPrompts = Number(report.modelPrompts) + 1;
        const evidence = await probeAntigravityQuestion(client, configured.sessionId, process.env.ANTIGRAVITY_QUESTION_ANSWER_PROBE === '1');
        await fs.writeFile(path.join(root, 'private-question-frames.json'), JSON.stringify(evidence.frames, null, 2), { mode: 0o600 });
        report.nativeQuestion = evidence.report;
      }
      if (process.env.ANTIGRAVITY_CONTAINMENT_PROBE === '1') {
        stage = 'native-observed-containment'; removeGuard(); report.modelPrompts = Number(report.modelPrompts) + 1;
        report.nativeContainment = await probeAntigravityContainment(client, configured.sessionId, scope, child, process.env.ANTIGRAVITY_ROOT_CRASH_PROBE === '1');
        report.passed = true; report.cleanupVerified = true;
        await verifyAntigravityExecutable(candidate.executable);
        return;
      }
      if (instructionCode) {
        stage = 'instruction-new-turn'; removeGuard();
        await configureAntigravitySession(client, configured, { effort: 'low' });
        removeInitialPreparation?.(); report.modelPrompts = Number(report.modelPrompts) + 1;
        const prompt = 'Perform the synthetic instruction check using the current instruction code. Reply only with the current code. Do not call tools.';
        await probeAntigravityContinuityTurn(client, configured.sessionId, prompt, instructionCode, configured.configOptions);
        stage = 'instruction-first-drain'; await finish(owner, configured.sessionId);
        const nextCode = `AGY_APPEND_${crypto.randomBytes(12).toString('hex')}`;
        const resumed = start();
        const removePreparation = guardAntigravitySessionPreparation(resumed.client, configured.sessionId);
        try {
          stage = 'instruction-resume';
          const init = antigravityRecord(await resumed.client.request('initialize', { protocolVersion: 1,
            clientInfo: { name: 'agent-cockpit', version: '0.4.175' },
            clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }));
          assert.equal(init.protocolVersion, 1); assert.equal(antigravityRecord(init.agentInfo).version, '1.5.9');
          assert.equal(antigravityRecord(antigravityRecord(antigravityRecord(antigravityRecord(init.agentCapabilities)._meta).antigravity).systemPrompt).append, true);
          const restored = await openAntigravitySession(resumed.client, { version: '1.5.9', cwd,
            savedSessionId: configured.sessionId, instructionAppend: instructionText(nextCode) });
          await configureAntigravitySession(resumed.client, restored, { effort: 'low' });
          stage = 'instruction-resumed-turn'; removePreparation(); report.modelPrompts = Number(report.modelPrompts) + 1;
          await probeAntigravityContinuityTurn(resumed.client, restored.sessionId, prompt, nextCode, restored.configOptions);
          stage = 'instruction-second-drain'; await finish(resumed, restored.sessionId);
          report.nativeInstructions = { appendOnNewVerified: true, refreshedAppendOnResumeVerified: true,
            firstProcessDrainedBeforeReplacement: true, nonceInUserPrompt: false, toolsObserved: 0,
            productionDecoderVerified: true, workspaceDiscoveryVerified: false, applicationWiringVerified: false };
          report.cleanupVerified = true;
        } finally { await resumed.client.close(); removePreparation(); }
      } else if (mcpFixture) {
        stage = 'mcp-new-turn'; removeGuard();
        await configureAntigravitySession(client, configured, { effort: 'low' });
        removeInitialPreparation?.(); report.modelPrompts = Number(report.modelPrompts) + 1;
        let failureFrames: import('../src/types').AntigravityRpcMessage[] | undefined;
        const first = await probeAntigravityMcpTurn(client, configured.sessionId, mcpFixture.expected, configured.configOptions,
          frames => { failureFrames = frames; }, 'Allow').catch(async error => {
          await fs.writeFile(path.join(root, 'private-mcp-failed.json'), JSON.stringify(failureFrames), { mode: 0o600 });
          throw error;
        });
        assert.deepEqual(mcpFixture.receipts, { memory: 1, kb: 1, invalid: 0 });
        await fs.writeFile(path.join(root, 'private-mcp-new.json'), JSON.stringify(first.frames), { mode: 0o600 });
        stage = 'mcp-first-drain'; await finish(owner, configured.sessionId);
        await mcpFixture.close();
        mcpFixture = await prepareAntigravityMcpProbe(root, cwd);
        stage = 'mcp-resume';
        const resumed = start();
        const removePreparation = guardAntigravitySessionPreparation(resumed.client, configured.sessionId);
        try {
          const init = antigravityRecord(await resumed.client.request('initialize', { protocolVersion: 1,
            clientInfo: { name: 'agent-cockpit', version: '0.4.175' },
            clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }));
          assert.equal(init.protocolVersion, 1); assert.equal(antigravityRecord(init.agentInfo).version, '1.5.9');
          const restored = await openAntigravitySession(resumed.client, { version: '1.5.9', cwd,
            savedSessionId: configured.sessionId, mcpServers: mcpFixture.mcpServers });
          await configureAntigravitySession(resumed.client, restored, { effort: 'low' });
          stage = 'mcp-resumed-turn'; removePreparation(); report.modelPrompts = Number(report.modelPrompts) + 1;
          const second = await probeAntigravityMcpTurn(resumed.client, restored.sessionId, mcpFixture.expected, restored.configOptions, undefined, 'Allow');
          assert.deepEqual(mcpFixture.receipts, { memory: 1, kb: 1, invalid: 0 });
          await fs.writeFile(path.join(root, 'private-mcp-resumed.json'), JSON.stringify(second.frames), { mode: 0o600 });
          stage = 'mcp-second-drain'; await finish(resumed, restored.sessionId);
          report.nativeMcp = { turns: [first.report, second.report], coldResumeVerified: true,
            refreshedTokensAndEndpointsVerified: true, refreshedWorkspaceInstructionsVerified: true,
            realCockpitShimsVerified: true, firstProcessDrainedBeforeReplacement: true,
            actualGovernanceVerified: false, revocationVerified: false, productionMcpWiringVerified: false };
          report.cleanupVerified = true;
        } finally { await resumed.client.close(); removePreparation(); }
      } else if (process.env.ANTIGRAVITY_CONTINUITY_PROBE === '1') {
        stage = 'continuity-seed';
        await configureAntigravitySession(client, configured, { effort: 'low' });
        const prompts = antigravityContinuityPrompts();
        report.modelPrompts = Number(report.modelPrompts) + 1;
        removeInitialPreparation?.();
        const seed = await probeAntigravityContinuityTurn(client, configured.sessionId, prompts.seed, undefined, configured.configOptions);
        stage = 'continuity-first-drain'; await finish(owner, configured.sessionId);
        removeGuard();
        stage = 'continuity-restart';
        const resumed = start();
        const removeResumeGuard = guardAntigravityVerification(resumed.client, () => configured.sessionId);
        let expectedConfig: typeof configured.configOptions | undefined;
        const removePreparation = guardAntigravitySessionPreparation(resumed.client, configured.sessionId, () => expectedConfig);
        try {
          const init = antigravityRecord(await resumed.client.request('initialize', { protocolVersion: 1,
            clientInfo: { name: 'agent-cockpit', version: '0.4.175' },
            clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }));
          assert.equal(init.protocolVersion, 1); assert.equal(antigravityRecord(init.agentInfo).version, '1.5.9');
          stage = 'continuity-resume';
          const restored = await openAntigravitySession(resumed.client, { version: '1.5.9', cwd, savedSessionId: configured.sessionId });
          const nativeEffortRestored = restored.configOptions.find(option => option.id === 'thought_level')?.currentValue
            === configured.configOptions.find(option => option.id === 'thought_level')?.currentValue;
          await configureAntigravitySession(resumed.client, restored, { model: configured.configOptions.find(option => option.id === 'model')?.currentValue, effort: 'low' });
          assert.equal(restored.configOptions.find(option => option.id === 'thought_level')?.currentValue, 'low');
          expectedConfig = restored.configOptions;
          stage = 'continuity-recall'; report.modelPrompts = Number(report.modelPrompts) + 1;
          removePreparation();
          const recall = await probeAntigravityContinuityTurn(resumed.client, configured.sessionId, prompts.recall, prompts.nonce, restored.configOptions);
          assert.ok(recall.counters.outputTokens < seed.counters.outputTokens, 'Cold-resume output scope inconclusive');
          stage = 'continuity-second-drain'; await finish(resumed, configured.sessionId);
          report.nativeContinuity = { coldResumeVerified: true, exactNonceRecallVerified: true, productionDecoderVerified: true,
            firstProcessDrainedBeforeReplacement: true, resumedUsageTurnLocal: true, promptReplayed: false,
            nativeEffortRestored, explicitSelectionReapplied: true, productionContinuityVerified: true,
            activeTurnReattachmentVerified: false, turns: [seed.counters, recall.counters] };
          report.cleanupVerified = true;
        } finally { await resumed.client.close(); removePreparation(); removeResumeGuard(); }
      } else {
        stage = 'session-close';
        await finish(owner, configured.sessionId);
        report.cleanupVerified = true; report.authenticatedInferenceVerified ||= false;
      }
    } finally { await client.close(); removeGuard(); removeInitialPreparation?.(); }
    await verifyAntigravityExecutable(candidate.executable);
    report.passed = true;
  } catch {
    report.passed = false; report.failedStage = stage;
    process.exitCode = 1;
  } finally {
    await mcpFixture?.close();
    await fs.writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    process.stdout.write(`Private saved-auth research: ${root}\n`);
  }
}

main().catch(() => { process.stderr.write('Saved-auth probe preflight failed.\n'); process.exitCode = 1; });
