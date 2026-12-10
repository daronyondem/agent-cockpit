jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'), resolveAntigravityChatRuntime: jest.fn(),
}));
jest.mock('../src/services/backends/antigravityNativeRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityNativeRuntime'), startAntigravityNativeRuntime: jest.fn(),
}));

import fs from 'fs/promises';
import { checkAntigravityProfile } from '../src/services/backends/antigravityReadiness';
import { AntigravityAdmission } from '../src/services/backends/antigravityAdmission';
import { AntigravityReadinessError } from '../src/services/backends/antigravityReadinessError';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { startAntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import type { CliProfile } from '../src/types';
import { chatCandidate, chatRuntime, deferred, nextTick, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

const profile: CliProfile = { id: 'synthetic-check', name: 'Synthetic', harness: 'antigravity', authMode: 'account', createdAt: '', updatedAt: '' };
const resolve = jest.mocked(resolveAntigravityChatRuntime), start = jest.mocked(startAntigravityNativeRuntime);
let fixture: ChatRuntimeFixture | undefined, options: Parameters<typeof chatRuntime>[1], roots: string[];
beforeEach(() => {
  fixture = undefined; options = {}; roots = [];
  resolve.mockReset().mockImplementation(async input => { roots.push(input.cwd); return chatCandidate(input); });
  start.mockReset().mockImplementation(async (candidate, _signal, own) => {
    fixture = chatRuntime(candidate, options); own(fixture.runtime); await fixture.runtime.initialize(); return fixture.runtime;
  });
});
afterEach(async () => {
  jest.restoreAllMocks();
  await fixture?.runtime.close().catch(() => {});
  await Promise.all(roots.map(root => fs.rm(root, { recursive: true, force: true })));
});
const exact = () => ({ prompt: (request, native) => {
  native.text(String((request.params?.prompt as Array<{ text: string }>)[0].text.match(/AGY_AUTH_[a-f0-9]+/)![0])); native.finish(request);
} } satisfies Parameters<typeof chatRuntime>[1]);

test('one exact fresh inference verifies login and reuses its validated catalog before checked cleanup', async () => {
  options = exact();
  const result = await checkAntigravityProfile(profile);
  expect(result).toMatchObject({ available: true, authenticated: true, status: 'ok', antigravity: { reason: 'verified' }, modelsAvailable: true, modelCount: 1 });
  expect(fixture!.requests.map(request => request.method)).toEqual(['initialize', 'session/new', 'session/prompt']);
  expect(fixture!.stop).toHaveBeenCalledTimes(1);
  await expect(fs.access(roots[0])).rejects.toThrow();
  expect(JSON.stringify(result)).not.toMatch(/AGY_AUTH_|native-session|native-model/);
});

test.each(['initialize', 'session/new', 'session/prompt'])('only exact verified auth-required RPC evidence means signed out (%s)', async method => {
  options = { hold: [method] }; const pending = checkAntigravityProfile(profile);
  while (!fixture) await nextTick(); fixture.fail(await fixture.waitForRequest(method), 'Authentication required');
  expect(await pending).toMatchObject({ authenticated: false, status: 'not-authenticated', antigravity: { reason: 'authentication-required' } });
  expect(fixture.requests.filter(request => request.method === 'session/prompt').length).toBe(method === 'session/prompt' ? 1 : 0);
  expect(start).toHaveBeenCalledTimes(1); expect(fixture.stop).toHaveBeenCalledTimes(1);
});

test.each(['HTTP 403 quota private-token', 'Authentication required please', 'network failed'])('unverified native prose is unknown authentication and never returned (%s)', async message => {
  options = { prompt: (request, native) => native.fail(request, message) };
  const result = await checkAntigravityProfile(profile);
  expect(result).toMatchObject({ authenticated: null, status: 'error', antigravity: { reason: 'request-failed' }, modelsAvailable: true });
  expect(JSON.stringify(result)).not.toContain(message);
  expect(fixture!.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
});

test('matching authentication prose without the verified RPC code is not signed-out evidence', async () => {
  options = { prompt: (request, native) => native.write({ jsonrpc: '2.0', id: request.id,
    error: { code: -32603, message: 'Authentication required', data: { account: 'private account' } } }) };
  const result = await checkAntigravityProfile(profile);
  expect(result).toMatchObject({ authenticated: null, antigravity: { reason: 'request-failed' } });
  expect(JSON.stringify(result)).not.toMatch(/private account|Authentication required/);
});

test('abort while passive resolution is outstanding cannot launch a late native owner', async () => {
  const candidate = deferred<ReturnType<typeof chatCandidate>>(), resolving = deferred();
  resolve.mockImplementationOnce(async input => { roots.push(input.cwd); resolving.resolve(); return candidate.promise; });
  const controller = new AbortController(), pending = checkAntigravityProfile(profile, controller.signal);
  await resolving.promise; controller.abort(); candidate.resolve(chatCandidate());
  expect(await pending).toMatchObject({ authenticated: null, antigravity: { reason: 'cancelled' } });
  expect(start).not.toHaveBeenCalled(); await expect(fs.access(roots[0])).rejects.toThrow();
});

test('invalid configuration remains unknown auth with a distinct local reason and no inference', async () => {
  options = { catalog: [] };
  expect(await checkAntigravityProfile(profile)).toMatchObject({ authenticated: null, status: 'error', antigravity: { reason: 'configuration-unavailable' }, modelsAvailable: false });
  expect(fixture!.requests.map(request => request.method)).toEqual(['initialize', 'session/new']);
});

test('incorrect inference reply does not establish authentication or trigger a retry', async () => {
  expect(await checkAntigravityProfile(profile)).toMatchObject({ authenticated: null, status: 'error', antigravity: { reason: 'verification-failed' } });
  expect(fixture!.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
});

test.each(['executable-missing', 'runtime-unsupported', 'profile-unsupported', 'helper-unavailable'] as const)('local %s evidence does not claim failed authentication', async reason => {
  resolve.mockRejectedValueOnce(new AntigravityReadinessError(reason, 'Fixed local reason'));
  expect(await checkAntigravityProfile(profile)).toMatchObject({ authenticated: null, antigravity: { reason } });
  expect(start).not.toHaveBeenCalled();
});

test('check success cannot settle ahead of cleanup or survive cancellation during its drain', async () => {
  const gate = deferred(), controller = new AbortController(); options = { ...exact(), closeGate: gate.promise };
  const pending = checkAntigravityProfile(profile, controller.signal); let settled = false; void pending.then(() => { settled = true; });
  while (!fixture) await nextTick(); await fixture.cleanupStarted; expect(settled).toBe(false);
  controller.abort(); gate.resolve();
  expect(await pending).toMatchObject({ authenticated: null, status: 'error', antigravity: { reason: 'cancelled' } });
});

test('unproved cleanup rejects even after exact inference and preserves scratch evidence', async () => {
  const gate = deferred(); options = { ...exact(), closeGate: gate.promise };
  const pending = checkAntigravityProfile(profile); void pending.catch(() => {});
  while (!fixture) await nextTick(); await fixture.cleanupStarted; gate.reject(new Error('private cleanup token'));
  await expect(pending).rejects.toThrow('cleanup failed'); await expect(fs.access(roots[0])).resolves.toBeUndefined();
});

test('pre-cancelled check never resolves or launches native work', async () => {
  const controller = new AbortController(); controller.abort();
  expect(await checkAntigravityProfile(profile, controller.signal)).toMatchObject({ authenticated: null, antigravity: { reason: 'cancelled' } });
  expect(resolve).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
});

test('invalid notification catalog keeps its configuration reason through the transport listener', async () => {
  options = { hold: ['session/new'] }; const pending = checkAntigravityProfile(profile);
  while (!fixture) await nextTick(); await fixture.waitForRequest('session/new');
  fixture.update({ sessionUpdate: 'config_option_update', configOptions: [] });
  expect(await pending).toMatchObject({ authenticated: null, antigravity: { reason: 'configuration-unavailable' } });
  expect(fixture.requests.some(request => request.method === 'session/prompt')).toBe(false);
});

test('scratch preparation failure makes no native owner and does not become a rejected native cleanup', async () => {
  jest.spyOn(fs, 'mkdtemp').mockRejectedValueOnce(new Error('private filesystem failure'));
  const result = await checkAntigravityProfile(profile);
  expect(result).toMatchObject({ authenticated: null, antigravity: { reason: 'request-failed' } });
  expect(start).not.toHaveBeenCalled(); expect(JSON.stringify(result)).not.toContain('private filesystem');
});

test('post-drain scratch removal failure is unknown readiness, not unproved native cleanup', async () => {
  options = exact(); jest.spyOn(fs, 'rm').mockRejectedValueOnce(new Error('private removal error'));
  expect(await checkAntigravityProfile(profile)).toMatchObject({ authenticated: null, antigravity: { reason: 'request-failed' } });
  expect(fixture!.stop).toHaveBeenCalledTimes(1);
});

test('late invalid activity at synchronous close handoff cannot report verified success after successful cleanup', async () => {
  options = exact();
  const close = AntigravityAcpClient.prototype.close;
  let injected = false;
  jest.spyOn(AntigravityAcpClient.prototype, 'close').mockImplementation(function(this: AntigravityAcpClient, error) {
    if (!injected && error?.message === 'Antigravity readiness check completed') {
      injected = true; fixture!.tool();
    }
    return close.call(this, error);
  });
  expect(await checkAntigravityProfile(profile)).toMatchObject({ authenticated: null, antigravity: { reason: 'request-failed' } });
  expect(fixture!.stop).toHaveBeenCalledTimes(1);
});

test.each(['before-start', 'during-resolve'] as const)(
  'cross-owner failed admission (%s) returns sanitized cleanup-failed readiness without spawning or leaving scratch',
  async timing => {
    const admission = new AntigravityAdmission();
    if (timing === 'before-start') admission.fail();
    else {
      resolve.mockImplementationOnce(async input => {
        roots.push(input.cwd); admission.fail(); return chatCandidate(input);
      });
    }
    const result = await checkAntigravityProfile(profile, undefined, admission);
    expect(result).toMatchObject({ authenticated: null, status: 'error', antigravity: { reason: 'cleanup-failed' } });
    expect(start).not.toHaveBeenCalled();
    for (const root of roots) await expect(fs.access(root)).rejects.toThrow();
  },
);

test('rejected check cleanup latches a supplied shared admission authority directly', async () => {
  const gate = deferred(), admission = new AntigravityAdmission();
  options = { ...exact(), closeGate: gate.promise };
  const pending = checkAntigravityProfile(profile, undefined, admission);
  void pending.catch(() => {});
  while (!fixture) await nextTick();
  await fixture.cleanupStarted;
  gate.reject(new Error('private check drain'));
  await expect(pending).rejects.toThrow('cleanup failed');
  expect(admission.isFailed).toBe(true);
});
