import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { CliProfileAuthService } from '../src/services/cliProfileAuthService';
import { validateProfileMetadataModel } from '../src/contracts/profileMetadata';

let env: ChatRouterEnv, adapter: AntigravityAdapter;
beforeEach(async () => {
  env = await createChatRouterEnv(); adapter = new AntigravityAdapter(); env.backendRegistry.register(adapter);
  const settings = await env.chatService.getSettings();
  await env.chatService.saveSettings({ ...settings, cliProfiles: [...(settings.cliProfiles || []), {
    id: 'agy-catalog', name: 'Synthetic', harness: 'antigravity', authMode: 'account', createdAt: '', updatedAt: '',
  }] });
});
afterEach(async () => { jest.restoreAllMocks(); await destroyChatRouterEnv(env); });

test('optional selected model is forwarded intact and metadata remains discovery only', async () => {
  const metadata = jest.spyOn(adapter, 'getMetadata').mockResolvedValue(adapter.metadata);
  const model = 'opaque/model + native?ID';
  const response = await env.request('GET', `/api/chat/cli-profiles/agy-catalog/metadata?model=${encodeURIComponent(model)}`);
  expect(response.status).toBe(200);
  expect(metadata).toHaveBeenCalledWith({ cliProfile: expect.objectContaining({ id: 'agy-catalog' }), model });
  expect(response.body).not.toHaveProperty('authenticated');
});

test.each(['model=', 'model=a&model=b', 'model%5Bname%5D=a', 'model=%00', `model=${'x'.repeat(501)}`])('malformed query does not start discovery (%s)', async query => {
  const metadata = jest.spyOn(adapter, 'getMetadata');
  expect((await env.request('GET', `/api/chat/cli-profiles/agy-catalog/metadata?${query}`)).status).toBe(400);
  expect(metadata).not.toHaveBeenCalled();
});

test('native catalog rejection has fixed text, not private error data', async () => {
  jest.spyOn(adapter, 'getMetadata').mockRejectedValue(new Error('private account token and model entitlement'));
  const response = await env.request('GET', '/api/chat/cli-profiles/agy-catalog/metadata');
  expect(response.status).toBe(503);
  expect(response.body.error).toBe('Antigravity native configuration discovery failed. Authentication is not established by discovery.');
});

test.each(['ok', 'error', 'not-authenticated'] as const)('Check login reuses its owned catalog evidence without a redundant discovery owner (%s)', async status => {
  const check = jest.spyOn(CliProfileAuthService.prototype, 'checkProfile').mockResolvedValue({
    profileId: 'agy-catalog', harness: 'antigravity', command: 'agy', available: true,
    authenticated: status === 'ok' ? true : status === 'not-authenticated' ? false : null,
    status, output: 'Fixed local outcome', modelsAvailable: true, modelCount: 2,
  });
  const metadata = jest.spyOn(adapter, 'getMetadata');
  const response = await env.request('POST', '/api/chat/cli-profiles/agy-catalog/test');
  expect(response.status).toBe(200); expect(response.body.result).toMatchObject({ status, modelsAvailable: true, modelCount: 2 });
  expect(check).toHaveBeenCalledTimes(1); expect(metadata).not.toHaveBeenCalled();
});

test('model validator neither coerces structured inputs nor changes opaque identifiers', () => {
  expect(validateProfileMetadataModel(undefined)).toBeUndefined();
  expect(validateProfileMetadataModel(' model/id ')).toBe(' model/id ');
  for (const value of [null, 1, {}, ['model'], '', ' ', 'x\n']) expect(() => validateProfileMetadataModel(value)).toThrow();
});
