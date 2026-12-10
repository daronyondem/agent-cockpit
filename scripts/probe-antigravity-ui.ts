import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import net from 'net';
import os from 'os';
import path from 'path';
import { execFile, spawnSync } from 'child_process';
import { promisify } from 'util';
import { pathToFileURL } from 'url';
import { setTimeout as delay } from 'timers/promises';
import type { Browser, Page } from '@playwright/test';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { AntigravityProcessIdentity, CliProfile, EffortLevel, ModelOption } from '../src/types';
import { antigravityUiScopeResult, runAntigravityUiScope, type AntigravityUiScopeResult } from './antigravityUiScenarios';
import { antigravityMediaUiScopeResult, runAntigravityMediaUiScope, type AntigravityMediaUiScopeResult } from './antigravityMediaUiScenarios';
import { antigravityCatalogUiScopeResult, emptyAntigravityCatalogUiResult, runAntigravityCatalogUiScope, type AntigravityCatalogUiScopeResult } from './antigravityCatalogUiScenarios';
import { antigravityHistoryUiScopeResult, runAntigravityHistoryUiScope, type AntigravityHistoryUiScopeResult } from './antigravityHistoryUiScenarios';
import { antigravityImageVerified } from '../src/services/backends/antigravityAttachments';

export type AntigravityUiScope = 'text' | 'decisions' | 'lifecycle' | 'usage' | 'media' | 'catalog' | 'history';

export function antigravityUiScope(env: NodeJS.ProcessEnv): AntigravityUiScope {
  const scope = env.ANTIGRAVITY_UI_SCOPE || 'text';
  assert.ok(['text', 'decisions', 'lifecycle', 'usage', 'media', 'catalog', 'history'].includes(scope), 'Unknown Antigravity UI scope');
  return scope as AntigravityUiScope;
}

export const ANTIGRAVITY_UI_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
const PROFILE_ID = 'antigravity-ui-fixture';
const PROFILE_NAME = 'Antigravity synthetic UI';
const exec = promisify(execFile);

export function validateAntigravityUiProbe(env: NodeJS.ProcessEnv, platform: string, arch: string, node: string): void {
  assert.equal(env.ANTIGRAVITY_UI_PROBE, '1', 'Set ANTIGRAVITY_UI_PROBE=1 for the selected real synthetic scope');
  assert.equal(env.ANTIGRAVITY_UI_ASSETS_READY, '1', 'Main must finish frozen-source full Jest and rebuild both production clients first');
  assert.equal(platform, 'darwin'); assert.equal(arch, 'arm64');
  assert.match(node, /^v26\./, 'Use the installed Node 26 runtime');
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined, 'Test updater policy is not native evidence');
  antigravityUiScope(env);
}

/** Do not inherit normal app configuration, provider tokens or PM2 ownership. */
export function antigravityUiFixtureEnv(env: NodeJS.ProcessEnv, root: string, port: number, secret: string): NodeJS.ProcessEnv {
  assert.ok(path.isAbsolute(root) && path.dirname(root) === '/private/tmp', 'Use a short realpath /tmp fixture');
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  assert.match(secret, /^[a-f0-9]{64}$/);
  assert.ok(env.HOME && path.isAbsolute(env.HOME), 'Retain shared terminal HOME/keyring');
  return { HOME: env.HOME, USER: env.USER, LOGNAME: env.LOGNAME, PATH: env.PATH, LANG: env.LANG,
    TMPDIR: root, PM2_HOME: path.join(root, 'pm2'), NODE_ENV: 'test', PORT: String(port), BASE_PATH: '',
    AGENT_COCKPIT_DATA_DIR: path.join(root, 'data'), AUTH_DATA_DIR: path.join(root, 'data/auth'),
    DEFAULT_WORKSPACE: path.join(root, 'workspace'), SESSION_SECRET: secret, WEB_BUILD_MODE: 'skip' };
}

export function antigravityUiSelection(body: unknown): { model: ModelOption; effort: EffortLevel } {
  const catalog = body as { profileId?: string; backend?: { id?: string; models?: ModelOption[]; modelCatalog?: { source?: string } } };
  assert.equal(catalog.profileId, PROFILE_ID, 'Wrong profile catalog');
  assert.equal(catalog.backend?.id, 'antigravity', 'Another provider must not supply fallback choices');
  assert.notEqual(catalog.backend.modelCatalog?.source, 'fallback');
  const models = catalog.backend.models || [];
  // Effort metadata belongs only to the current native model, not an invented static list.
  const model = models.find(model => model.default && model.supportedEffortLevels?.length);
  assert.ok(model && typeof model.id === 'string' && model.id && typeof model.label === 'string');
  const effort = model.supportedEffortLevels!.includes('low') ? 'low' : model.supportedEffortLevels![0];
  return { model, effort };
}

export function assertAntigravityUiRequest(body: Record<string, unknown>, model: string, effort: EffortLevel, prompt: string): void {
  assert.equal(body.cliProfileId, PROFILE_ID); assert.equal(body.backend, 'antigravity');
  assert.equal(body.model, model); assert.equal(body.effort, effort); assert.equal(body.content, prompt);
  assert.ok(!body.attachments || Array.isArray(body.attachments) && body.attachments.length === 0);
}

export function assertAntigravityUiFrames(frames: BrowserStreamFrame[], nonce: string): void {
  assert.equal(frames.filter(frame => frame.type === 'done').length, 1, 'Missing/duplicate browser terminal frame');
  assert.equal(frames.some(frame => frame.type === 'error' || frame.type === 'tool_activity'), false,
    'Unexpected tool/decision/error in plain text scope; never approve or retry');
  assert.ok(frames.filter(frame => frame.type === 'text').map(frame => frame.type === 'text' ? frame.content : '').join('').includes(nonce),
    'The browser did not receive the synthetic reply');
}

export interface AntigravityUiResults {
  stage: string;
  selectedScope?: AntigravityUiScope;
  scopeResults?: AntigravityUiScopeResult;
  mediaResults?: AntigravityMediaUiScopeResult;
  catalogResults?: AntigravityCatalogUiScopeResult;
  historyResults?: AntigravityHistoryUiScopeResult;
  passed: boolean;
  cleanupVerified: boolean;
  inferenceAttempts: number;
  desktopSelection: boolean;
  desktopReply: boolean;
  persistedReload: boolean;
  mobileSelectionHistory: boolean;
  mobileReply: boolean;
  unknownProfileRejected: boolean;
}

/** Fixed fields only; no native prose, credentials, opaque IDs or fixture paths. */
export function antigravityUiReport(results: AntigravityUiResults, helperSha256?: string) {
  const selectedScope = results.selectedScope || 'text';
  const scopeResults = selectedScope === 'text' || selectedScope === 'media' || selectedScope === 'catalog' || selectedScope === 'history' || !results.scopeResults ? undefined
    : antigravityUiScopeResult(selectedScope, results.scopeResults);
  const mediaResults = selectedScope === 'media' && results.mediaResults ? antigravityMediaUiScopeResult(results.mediaResults) : undefined;
  const catalogResults = selectedScope === 'catalog' && results.catalogResults ? antigravityCatalogUiScopeResult(results.catalogResults) : undefined;
  const historyResults = selectedScope === 'history' && results.historyResults ? antigravityHistoryUiScopeResult(results.historyResults) : undefined;
  if (catalogResults) assert.equal(catalogResults.inferenceAttempts, results.inferenceAttempts, 'Catalog attempt accounting mismatch');
  if (historyResults) assert.equal(historyResults.inferenceAttempts, results.inferenceAttempts, 'History attempt accounting mismatch');
  if (scopeResults) {
    assert.ok(Number.isSafeInteger(results.inferenceAttempts) && results.inferenceAttempts >= 0);
    assert.equal(scopeResults.inferenceAttempts, results.inferenceAttempts, 'Native attempt accounting mismatch');
  }
  if (results.passed) {
    assert.equal(results.stage, 'complete'); assert.ok(results.cleanupVerified && results.unknownProfileRejected);
    if (selectedScope === 'text') {
      assert.equal(results.inferenceAttempts, 2);
      assert.ok(results.desktopSelection && results.desktopReply && results.persistedReload && results.mobileSelectionHistory && results.mobileReply);
    } else if (selectedScope === 'media') { assert.ok(mediaResults?.passed); assert.equal(mediaResults.inferenceAttempts, results.inferenceAttempts); }
    else if (selectedScope === 'catalog') { assert.ok(catalogResults?.passed); assert.equal(results.inferenceAttempts, 1); }
    else if (selectedScope === 'history') { assert.ok(historyResults?.passed); assert.equal(results.inferenceAttempts, 2); }
    else { assert.ok(scopeResults?.passed); assert.equal(scopeResults.inferenceAttempts, results.inferenceAttempts); }
    assert.match(helperSha256 || '', /^[a-f0-9]{64}$/);
  }
  return { schemaVersion: 1, scope: `production-assets-desktop-mobile-${selectedScope}-private-pm2`, selectedScope,
    ...(scopeResults ? { scopeResults } : {}), cliVersion: '1.5.9',
    ...(mediaResults ? { mediaResults } : {}),
    ...(catalogResults ? { catalogResults } : {}),
    ...(historyResults ? { historyResults } : {}),
    executableSha256: ANTIGRAVITY_UI_SHA256, helperSha256, platform: process.platform, arch: process.arch, node: process.version,
    stage: /^(preflight|fixture|desktop|reload|mobile|cleanup|complete|settings-catalog|(?:desktop|mobile)-(?:catalog|media|history|decisions|stop|complete|usage-[12])|usage-server-restart)$/.test(results.stage)
      ? results.stage : 'unknown', passed: results.passed, cleanupVerified: results.cleanupVerified, inferenceAttempts: results.inferenceAttempts,
    desktopSelection: results.desktopSelection, desktopReply: results.desktopReply, persistedReload: results.persistedReload,
    mobileSelectionHistory: results.mobileSelectionHistory, mobileReply: results.mobileReply, unknownProfileRejected: results.unknownProfileRejected,
    realAdapter: true, sharedTerminalAuth: true, promptRetried: false,
    ...(selectedScope === 'catalog' ? { catalogCertified: results.passed, otherPlatformsCertified: false } : {}),
    stopCertified: results.passed && selectedScope === 'lifecycle', decisionsCertified: results.passed && selectedScope === 'decisions',
    physicalMobileCertified: false, memoryKbCertified: false, accountIsolationCertified: false, escapedChildContainmentCertified: false };
}

export async function cleanupAntigravityUiProbe(stopServer: () => Promise<void>, stopDaemon: () => Promise<void>, removeData: () => Promise<void>): Promise<void> {
  await stopServer(); await stopDaemon(); await removeData();
}

export function assertAntigravityUiProcess(current: AntigravityProcessIdentity | undefined, expected: AntigravityProcessIdentity | undefined): void {
  assert.ok(current && expected && !current.zombie && current.pid === expected.pid && current.started === expected.started
    && current.uid === expected.uid && current.realUid === expected.realUid, 'Fixture process ownership changed');
}

async function main(): Promise<void> {
  validateAntigravityUiProbe(process.env, process.platform, process.arch, process.version);
  const selectedScope = antigravityUiScope(process.env);
  const repo = await fs.realpath(path.resolve(__dirname, '..'));
  for (const client of ['v2-built', 'mobile-built']) {
    const html = await fs.readFile(path.join(repo, 'public', client, 'index.html'), 'utf8');
    assert.match(html, /assets\/[^"']+\.js/, 'Production assets are missing; this probe never builds them');
  }
  const { chromium, expect: baseExpect } = await import('@playwright/test');
  await fs.access(chromium.executablePath()); // Never install a browser implicitly.
  const expect = baseExpect.configure({ timeout: 120_000 });
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-ui-')); await fs.chmod(root, 0o700);
  const lockPath = '/tmp/agent-cockpit-antigravity-ui-compat.lock';
  const lock = await fs.open(lockPath, 'wx', 0o600);
  await lock.writeFile(JSON.stringify({ pid: process.pid, root })); await lock.close();
  const workspace = path.join(root, 'workspace'), data = path.join(root, 'data');
  const results: AntigravityUiResults = { stage: 'preflight', selectedScope, passed: false, cleanupVerified: false, inferenceAttempts: 0,
    desktopSelection: false, desktopReply: false, persistedReload: false, mobileSelectionHistory: false, mobileReply: false, unknownProfileRejected: false };
  let browser: Browser | undefined, fixtureStarted = false, helperSha256: string | undefined;
  let failureMessage: string | undefined;
  let pm2Env: NodeJS.ProcessEnv = {}, interrupted = false, observationFailed = false;
  let serverPid: number | undefined, daemonIdentity: AntigravityProcessIdentity | undefined;
  const observed = new Map<number, AntigravityProcessIdentity>();
  let inspection: Promise<void> = Promise.resolve(), watcher: NodeJS.Timeout | undefined;
  let aborting: Promise<unknown> | undefined;
  let inspector: ReturnType<typeof import('../src/services/backends/antigravityMacProcess').antigravityMacInspector> | undefined;
  const app = `ag-ui-${process.pid}`;
  const pm2 = async (args: string[]) => {
    if (daemonIdentity && inspector) {
      const current = (await inspector.snapshot([daemonIdentity.pid])).find(item => item.pid === daemonIdentity!.pid && !item.zombie);
      assertAntigravityUiProcess(current, daemonIdentity);
    }
    return (await exec(process.execPath, [path.join(repo, 'node_modules/pm2/bin/pm2'), ...args],
      { cwd: root, env: pm2Env, timeout: 30_000, maxBuffer: 2 * 1024 * 1024 })).stdout;
  };
  const list = async () => JSON.parse(await pm2(['jlist', '--silent'])) as Array<{ name: string; pid: number; pm2_env: { status: string; exit_code?: number } }>;
  const interrupt = () => { interrupted = true; void browser?.close().catch(() => {}); };
  process.on('SIGINT', interrupt); process.on('SIGTERM', interrupt);
  const deadline = setTimeout(interrupt, (selectedScope === 'text' ? 8 : 15) * 60_000);
  async function observe() {
    assert.ok(inspector && serverPid);
    const snapshot = await inspector.snapshot([serverPid, ...observed.keys()]);
    const owned = new Set([serverPid, ...observed.keys()]);
    let previous: number;
    do { previous = owned.size; for (const item of snapshot) if (owned.has(item.parent)) owned.add(item.pid); } while (previous !== owned.size);
    for (const item of snapshot) if (owned.has(item.pid) && !item.zombie) {
      const prior = observed.get(item.pid);
      assert.ok(!prior || prior.started === item.started && prior.uid === item.uid && prior.realUid === item.realUid, 'Observed fixture PID identity changed');
      // Retain the observed ancestry edge after a native launcher reparents a tool.
      observed.set(item.pid, prior || item);
    }
  }
  try {
    await fs.mkdir(workspace, { mode: 0o700 }); await fs.mkdir(path.join(data, 'chat'), { recursive: true, mode: 0o700 });
    await fs.writeFile(path.join(data, 'chat/settings.json'), JSON.stringify({ theme: 'light', sendBehavior: 'enter', systemPrompt: '' }), { mode: 0o600 });
    await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Synthetic browser fixture\nOnly perform the exact synthetic prompt action in this directory. Never change a requested command, run unrelated tools, use web/MCP/Memory/KB/Context/Routines, start agents, read outside this directory, access credentials, login, install, update or retry.\n', { mode: 0o600 });
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');
    const now = new Date().toISOString();
    const profile: CliProfile = { id: PROFILE_ID, name: PROFILE_NAME, harness: 'antigravity', authMode: 'account',
      command: process.env.ANTIGRAVITY_UI_COMMAND, createdAt: now, updatedAt: now };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-ui' });
    assert.equal(candidate.executable.sha256, ANTIGRAVITY_UI_SHA256); profile.command = candidate.command;
    const helper = await resolveAntigravityNativeHelper(repo); helperSha256 = helper.sha256; inspector = antigravityMacInspector(helper);
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper);
    const port = await new Promise<number>((resolve, reject) => { const server = net.createServer(); server.on('error', reject);
      server.listen(0, '127.0.0.1', () => { const port = (server.address() as net.AddressInfo).port; server.close(error => error ? reject(error) : resolve(port)); }); });
    pm2Env = antigravityUiFixtureEnv({ ...process.env, HOME: os.homedir() }, root, port, crypto.randomBytes(32).toString('hex'));
    const config = path.join(root, 'ecosystem.config.cjs');
    // cwd is private so dotenv cannot fill missing keys from the repository's .env.
    await fs.writeFile(config, `module.exports=${JSON.stringify({ apps: [{ name: app, cwd: root, script: path.join(repo, 'server.ts'),
      interpreter: process.execPath, node_args: ['--import', pathToFileURL(path.join(repo, 'node_modules/tsx/dist/loader.mjs')).href],
      autorestart: false, kill_timeout: 20_000, out_file: path.join(root, 'server-out.log'), error_file: path.join(root, 'server-error.log'), env: pm2Env }] })};\n`, { mode: 0o600 });
    assert.equal(interrupted, false);
    results.stage = 'fixture'; fixtureStarted = true; await pm2(['start', config, '--only', app, '--silent']);
    const daemonPid = Number((await fs.readFile(path.join(root, 'pm2/pm2.pid'), 'utf8')).trim());
    daemonIdentity = (await inspector.snapshot([daemonPid])).find(item => item.pid === daemonPid && !item.zombie);
    assert.ok(daemonIdentity, 'Private PM2 daemon was not observed');
    const apps = await list(); assert.equal(apps.length, 1); assert.equal(apps[0].name, app); serverPid = apps[0].pid;
    await observe(); assert.ok(observed.has(serverPid), 'Server root observation failed');
    watcher = setInterval(() => { inspection = inspection.then(observe).catch(() => { observationFailed = true; interrupt(); }); }, 250);
    const base = `http://127.0.0.1:${port}`;
    await expect.poll(async () => { try { return (await fetch(`${base}/api/chat/version`, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; } }, { timeout: 60_000 }).toBe(true);
    assert.equal(interrupted || observationFailed, false);
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(120_000);
    const csrf = (await (await page.request.get(`${base}/api/csrf-token`)).json()).csrfToken;
    assert.ok(typeof csrf === 'string' && csrf); const headers = { 'x-csrf-token': csrf };
    const unauthorized = await page.request.get(`${base}/api/chat/settings`, { headers: { 'X-Forwarded-Host': 'remote.fixture.invalid' } });
    assert.equal(unauthorized.status(), 401, 'Remote requests must retain the auth wall');
    const savedSettings = await page.request.put(`${base}/api/chat/settings`, { headers, data: { theme: 'light', sendBehavior: 'enter', systemPrompt: '',
      cliProfiles: [profile], defaultCliProfileId: profile.id, defaultBackend: 'antigravity' } });
    assert.ok(savedSettings.ok()); assert.equal((await savedSettings.json()).cliProfiles.find((row: CliProfile) => row.id === profile.id)?.harness, 'antigravity');
    assert.ok((await page.request.post(`${base}/api/chat/install/welcome-complete`, { headers, data: {} })).ok());
    const unknown = await page.request.post(`${base}/api/chat/conversations`, { headers, data: { title: 'Rejected synthetic profile', workingDir: workspace,
      cliProfileId: 'missing-ui-profile', backend: 'antigravity' } });
    assert.equal(unknown.status(), 400); assert.match((await unknown.json()).error, /profile not found/i); results.unknownProfileRejected = true;
    assert.equal(interrupted || observationFailed, false);
    if (selectedScope === 'catalog') {
      results.catalogResults = emptyAntigravityCatalogUiResult();
      await runAntigravityCatalogUiScope({ page, base, headers, workspace, profileId: profile.id, profileName: PROFILE_NAME,
        result: results.catalogResults,
        onAttempt: () => {
          assert.equal(interrupted || observationFailed, false); assert.equal(results.inferenceAttempts, 0, 'Exactly one Check login; no retry');
          results.inferenceAttempts++;
        },
        onStage: stage => { results.stage = stage; },
        nativeRootCount: async () => {
          inspection = inspection.then(observe); await inspection;
          // Native ACP roots are detached direct server children; helper/keyring children are not roots.
          return [...observed.values()].filter(item => item.parent === serverPid && item.group === item.pid).length;
        } });
      assert.equal(interrupted || observationFailed, false);
      await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper); results.passed = true;
      return;
    }
    const metadata = await page.request.get(`${base}/api/chat/cli-profiles/${profile.id}/metadata`); assert.ok(metadata.ok());
    const { model, effort } = antigravityUiSelection(await metadata.json());
    if (selectedScope !== 'text') {
      const scopeContext = { page, base, headers, workspace,
        profileId: profile.id, model, effort,
        onAttempt: () => {
          assert.equal(interrupted || observationFailed, false);
          assert.ok(results.inferenceAttempts < (selectedScope === 'decisions' ? 6 : selectedScope === 'lifecycle' || selectedScope === 'media' ? 8 : 4),
            'Selected native attempt budget exceeded; never retry');
          results.inferenceAttempts++;
        },
        onStage: (stage: string) => { results.stage = stage; },
        observeOwned: async (conversationId: string) => {
          assert.ok(inspector);
          const response = await page.request.get(`${base}/api/chat/active-streams`); assert.ok(response.ok());
          const body = await response.json(); const pid = body.streams.find((row: { id: string }) => row.id === conversationId)?.runtime?.processId;
          if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('Running native stream has no observed runtime PID');
          const snapshot = await inspector.snapshot([pid, ...observed.keys()]); const root = snapshot.find(item => item.pid === pid && !item.zombie);
          if (!root) throw new Error('Active stream runtime PID no longer identifies a live native root');
          const owned = new Set([pid]); let previous: number;
          do {
            previous = owned.size;
            for (const item of [...observed.values(), ...snapshot]) if (owned.has(item.parent)) owned.add(item.pid);
          } while (previous !== owned.size);
          return snapshot.filter(item => owned.has(item.pid) && !item.zombie
            && (!observed.has(item.pid) || observed.get(item.pid)!.started === item.started));
        },
        verifyGone: async (identities: AntigravityProcessIdentity[]) => {
          assert.ok(inspector && identities.length > 1);
          const snapshot = await inspector.snapshot(identities.map(item => item.pid));
          assert.equal(snapshot.some(current => !current.zombie && identities.some(item => current.pid === item.pid && current.started === item.started)), false,
            'Observed native process survived browser Stop');
        },
        restartServer: async () => {
          assert.ok(inspector && serverPid); const apps = await list();
          assert.equal(apps.length, 1); assert.equal(apps[0].name, app); assert.equal(apps[0].pid, serverPid);
          assertAntigravityUiProcess((await inspector.snapshot([serverPid])).find(item => item.pid === serverPid), observed.get(serverPid));
          await pm2(['sendSignal', 'SIGINT', app]);
          await expect.poll(async () => (await list())[0]?.pid, { timeout: 20_000 }).toBe(0);
          assert.equal((await list())[0]?.pm2_env.exit_code, 0, 'Fixture restart must await successful native teardown');
          clearInterval(watcher); await inspection;
          const remaining = await inspector.snapshot([...observed.keys()]);
          assert.equal(remaining.some(item => !item.zombie && observed.get(item.pid)?.started === item.started), false);
          // No observation can adopt the replacement through the old PID.
          observed.clear(); serverPid = undefined;
          assert.equal(interrupted || observationFailed, false, 'Interrupted fixture must not launch a replacement');
          await pm2(['restart', app, '--silent']); const replacement = await list();
          assert.equal(replacement.length, 1); assert.equal(replacement[0].name, app); serverPid = replacement[0].pid;
          await observe(); assert.ok(observed.has(serverPid));
          watcher = setInterval(() => { inspection = inspection.then(observe).catch(() => { observationFailed = true; interrupt(); }); }, 250);
          await expect.poll(async () => { try { return (await fetch(`${base}/api/chat/version`, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; } }, { timeout: 60_000 }).toBe(true);
        } };
      if (selectedScope === 'media') {
        assert.ok(antigravityImageVerified(model.id, '1.5.9'), 'Media requires a verified PNG model');
        results.mediaResults = await runAntigravityMediaUiScope(scopeContext);
      } else if (selectedScope === 'history') {
        assert.ok(antigravityImageVerified(model.id, '1.5.9'), 'History upload scope requires a verified PNG model');
        results.historyResults = await runAntigravityHistoryUiScope(scopeContext);
      } else results.scopeResults = await runAntigravityUiScope(selectedScope, scopeContext);
      assert.equal(interrupted || observationFailed, false);
      await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper); results.passed = true;
      return;
    }
    const created = await page.request.post(`${base}/api/chat/conversations`, { headers, data: { title: 'Antigravity synthetic browser history', workingDir: workspace,
      cliProfileId: profile.id, backend: 'antigravity', model: model.id, effort } });
    assert.ok(created.ok()); const conversation = await created.json();
    for (const feature of ['memory', 'kb', 'workspace-context', 'routines']) {
      const disabled = await page.request.put(`${base}/api/chat/workspaces/${conversation.workspaceId}/${feature}/enabled`, { headers, data: { enabled: false } });
      assert.ok(disabled.ok()); assert.equal((await disabled.json()).enabled, false);
    }
    const read = async () => { const response = await page.request.get(`${base}/api/chat/conversations/${conversation.id}`); assert.ok(response.ok()); return response.json(); };
    const frames: BrowserStreamFrame[] = []; let collecting = false, violation = false;
    page.on('websocket', socket => {
      if (!socket.url().includes(conversation.id)) return;
      socket.on('framereceived', frame => {
        if (!collecting) return;
        try {
          const value = JSON.parse(String(frame.payload)) as BrowserStreamFrame; frames.push(value);
          if (value.type === 'tool_activity' || value.type === 'error') {
            violation = true; aborting ??= page.request.post(`${base}/api/chat/conversations/${conversation.id}/abort`, { headers }).catch(() => {});
          }
        } catch { violation = true; }
      });
    });
    const selectDesktop = async () => {
      await expect(page.locator('.composer').getByLabel(/^(CLI Profile|CLI profile locked for this session)$/)).toHaveValue(profile.id);
      await expect(page.getByLabel('Model', { exact: true })).toHaveValue(model.id);
      await expect(page.getByLabel('Adaptive reasoning effort', { exact: true })).toHaveValue(effort);
      await expect(page.getByLabel('Claude Code mode', { exact: true })).toHaveCount(0);
      await expect(page.getByLabel('Codex service tier', { exact: true })).toHaveCount(0);
      await expect(page.locator('.goal-toggle')).toHaveCount(0);
    };
    async function send(currentPage: Page, mobile: boolean, nonce: string) {
      assert.equal(interrupted || observationFailed, false); frames.length = 0; collecting = true;
      const prompt = `Reply with exactly ${nonce} and nothing else. Do not call tools, read files or retry.`;
      const composer = currentPage.locator(mobile ? 'footer.composer' : 'div.composer').first();
      await composer.locator('textarea').fill(prompt);
      const responsePromise = currentPage.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/chat/conversations/${conversation.id}/message`);
      results.inferenceAttempts++; await composer.getByRole('button', { name: 'Send', exact: true }).click();
      const response = await responsePromise; assert.equal(response.status(), 200); assert.equal((await response.json()).streamReady, true);
      assertAntigravityUiRequest(response.request().postDataJSON(), model.id, effort, prompt);
      await expect.poll(async () => (await read()).messages.filter((message: { role: string; turn?: string }) => message.role === 'assistant' && message.turn === 'final')
        .at(-1)?.content.trim()).toBe(nonce);
      await expect.poll(async () => (await (await currentPage.request.get(`${base}/api/chat/active-streams`)).json()).ids.includes(conversation.id)).toBe(false);
      await expect((mobile ? currentPage.locator('.message.assistant') : currentPage.locator('.msg-agent')).filter({ hasText: nonce }).last()).toBeVisible();
      assert.equal(violation || interrupted || observationFailed, false); assertAntigravityUiFrames(frames, nonce); collecting = false;
      const saved = await read(); assert.equal(saved.backend, 'antigravity'); assert.equal(saved.cliProfileId, profile.id);
      assert.equal(saved.model, model.id); assert.equal(saved.effort, effort);
      assert.equal(saved.messages.filter((message: { role: string }) => message.role === 'user').length, results.inferenceAttempts);
      assert.ok(saved.externalSessionId); return saved.externalSessionId as string;
    }
    results.stage = 'desktop';
    await page.goto(`${base}/v2/`); await page.getByLabel('Workspace filter').selectOption(conversation.workspaceId);
    await page.locator(`.sb-row[data-conv-id="${conversation.id}"]`).click(); await selectDesktop(); results.desktopSelection = true;
    const desktopNonce = `AGY_UI_DESKTOP_${crypto.randomBytes(12).toString('hex')}`;
    const nativeSession = await send(page, false, desktopNonce); results.desktopReply = true;
    results.stage = 'reload'; await page.reload(); await page.getByLabel('Workspace filter').selectOption(conversation.workspaceId);
    await page.locator(`.sb-row[data-conv-id="${conversation.id}"]`).click(); await selectDesktop();
    await expect(page.locator('.msg-agent').filter({ hasText: desktopNonce }).last()).toBeVisible(); results.persistedReload = true;
    results.stage = 'mobile'; await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`${base}/mobile/`);
    await page.locator('.conversation-card').filter({ hasText: (await read()).title }).click();
    await expect(page.locator('.message.assistant').filter({ hasText: desktopNonce }).last()).toBeVisible();
    await page.locator('.composer-profile').click(); const dialog = page.getByRole('dialog').filter({ hasText: 'Run Settings' });
    await expect(dialog.getByRole('button', { name: PROFILE_NAME, exact: true })).toHaveClass(/selected/);
    await expect(dialog.getByRole('button', { name: PROFILE_NAME, exact: true })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: model.label, exact: true })).toHaveClass(/selected/);
    await expect(dialog.getByRole('button', { name: effort, exact: true })).toHaveClass(/selected/);
    await expect(dialog.getByRole('button', { name: 'Fast', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Ultracode', exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Goal', exact: true })).toHaveCount(0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); results.mobileSelectionHistory = true;
    const mobileNonce = `AGY_UI_MOBILE_${crypto.randomBytes(12).toString('hex')}`;
    assert.equal(await send(page, true, mobileNonce), nativeSession, 'Client navigation must retain native session identity'); results.mobileReply = true;
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper); results.passed = true;
  } catch (error) {
    // Raw exceptions can include private browser/native payloads; do not publish them.
    results.passed = false;
    failureMessage = error instanceof Error ? error.stack || error.message : 'unknown local failure';
  } finally {
    clearTimeout(deadline); clearInterval(watcher); await inspection; await aborting;
    if (results.passed) results.stage = 'cleanup';
    try {
      try { await browser?.close(); } catch { results.passed = false; }
      await cleanupAntigravityUiProbe(async () => {
        if (!fixtureStarted) return;
        assert.ok(daemonIdentity, 'Private PM2 daemon ownership was never captured');
        const apps = await list(); assert.ok(apps.every(item => item.name === app), 'Unexpected private PM2 application');
        const fixture = apps.find(item => item.name === app);
        if (fixture?.pm2_env.status === 'online') {
          assert.ok(inspector && serverPid); assert.equal(fixture.pid, serverPid);
          assertAntigravityUiProcess((await inspector.snapshot([serverPid])).find(item => item.pid === serverPid), observed.get(serverPid));
          await pm2(['sendSignal', 'SIGINT', app]);
        }
        let stopped = false;
        for (let attempt = 0; attempt < 60 && !stopped; attempt++) {
          const current = (await list()).find(item => item.name === app);
          stopped = !current || current.pid === 0 && current.pm2_env.status !== 'online';
          if (!stopped) { await observe(); await delay(250); }
          else assert.equal(current?.pm2_env.exit_code, 0, 'Server failed or force-exited; cleanup is not certified');
        }
        assert.ok(stopped && inspector, 'Production SIGINT teardown did not finish');
        const remaining = await inspector.snapshot([...observed.keys()]);
        assert.equal(remaining.some(item => !item.zombie && observed.get(item.pid)?.started === item.started), false, 'Observed fixture descendant survived');
        assert.equal(observationFailed, false, 'Fixture identity observation failed'); await pm2(['delete', app]);
      }, async () => {
        if (!fixtureStarted) return;
        assert.ok(daemonIdentity && inspector, 'Private daemon ownership is unproved');
        await pm2(['kill']);
        let remaining: AntigravityProcessIdentity[] = [];
        for (let attempt = 0; attempt < 20; attempt++) {
          remaining = await inspector.snapshot([daemonIdentity.pid]);
          if (!remaining.some(item => !item.zombie && item.started === daemonIdentity!.started && item.pid === daemonIdentity!.pid)) break;
          await delay(100);
        }
        assert.equal(remaining.some(item => !item.zombie && item.started === daemonIdentity!.started && item.pid === daemonIdentity!.pid), false, 'Private PM2 daemon survived');
      }, async () => { await fs.rm(data, { recursive: true, force: true }); await fs.rm(workspace, { recursive: true, force: true }); });
      results.cleanupVerified = true; if (results.passed && !interrupted) results.stage = 'complete'; else results.passed = false;
    } catch { results.passed = false; }
    process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt);
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
    if (failureMessage) await fs.writeFile(path.join(root, 'private-failure.log'), failureMessage, { mode: 0o600 });
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify({ ...antigravityUiReport(results, helperSha256),
      revision: /^[a-f0-9]{40}$/.test(revision) ? revision : null }, null, 2), { mode: 0o600 });
    if (results.cleanupVerified) {
      const owner = JSON.parse(await fs.readFile(lockPath, 'utf8')); assert.equal(owner.pid, process.pid); assert.equal(owner.root, root); await fs.unlink(lockPath);
    }
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} scoped browser probe. Private sanitized report: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Cleanup is unproved; retain private scratch and do not retry or remove its owners blindly.\n');
    if (!results.passed) process.exitCode = 1;
  }
}

if (require.main === module) void main().catch(() => { process.stderr.write('Antigravity UI probe preflight failed; no native prompt retried.\n'); process.exitCode = 1; });
