import { antigravityConfigOptions, antigravityModels, configureAntigravity } from '../src/services/backends/antigravityModels';
import type { AntigravityConfigSession } from '../src/types';

const raw = () => [
  { id: 'model', type: 'select', currentValue: 'gemini-current', options: [{ value: 'gemini-current', name: 'Current' }, { value: 'other', name: 'Other' }] },
  { id: 'thought_level', type: 'select', currentValue: 'high', options: [{ value: 'high', name: 'High' }, { value: 'low', name: 'Low' }] },
];
function fixture() {
  const current = raw();
  const request = jest.fn(async (_method, params) => {
    current.find(option => option.id === params.configId)!.currentValue = params.value;
    return { configOptions: current };
  });
  const close = jest.fn(async () => {});
  const session: AntigravityConfigSession = { sessionId: 'native-id', configOptions: antigravityConfigOptions(current),
    defaults: { model: 'gemini-current', thought_level: 'high' }, request, close };
  return { current, request, close, session };
}

test('native projection preserves exact account catalog and effort belongs only to selected model', () => {
  const models = antigravityModels(antigravityConfigOptions(raw()));
  expect(models[0]).toMatchObject({ id: 'gemini-current', default: true, supportedEffortLevels: ['high', 'low'] });
  expect(models[1].supportedEffortLevels).toBeUndefined();
  for (const model of models) expect(model.capabilities).toEqual({ input: { text: true }, output: { text: true } });
});

test('image metadata requires native image capability and exact verified model identity', () => {
  const options = antigravityConfigOptions([{ ...raw()[0], currentValue: 'gemini-3.8-flash', options: [
    { value: 'gemini-3.8-flash', name: 'Verified' }, { value: 'other', name: 'Unverified' },
  ] }, raw()[1]]);
  expect(antigravityModels(options)[0].capabilities?.input?.image).toBeUndefined();
  expect(antigravityModels(options, true)[0].capabilities?.input?.image).toBe(true);
  expect(antigravityModels(options, true)[1].capabilities?.input?.image).toBeUndefined();
});

test.each([undefined, {}, [raw()[0], raw()[0]], [{ ...raw()[0], currentValue: 'missing' }],
  [{ ...raw()[0], type: 'private' }], [{ ...raw()[0], options: [] }],
  [{ ...raw()[0], options: [{ value: 'gemini-current', name: 'Current' }, { value: 'gemini-current', name: 'Duplicate' }] }]])('rejects unusable catalog without value disclosure (%#)', value => {
  expect(() => antigravityConfigOptions(value)).toThrow(/Antigravity configuration/);
});

test('configuration uses literal native ID/value, confirms response and restores captured defaults', async () => {
  const value = fixture();
  await configureAntigravity(value.session, { model: 'other', effort: 'low' });
  expect(value.request).toHaveBeenCalledWith('session/set_config_option', { sessionId: 'native-id', configId: 'model', value: 'other' });
  expect(await configureAntigravity(value.session, {})).toBe('gemini-current');
  expect(value.session.configOptions[1].currentValue).toBe('high'); expect(value.request).toHaveBeenCalledTimes(4);
});

test('unchanged configuration makes no native mutation request', async () => {
  const value = fixture(); expect(await configureAntigravity(value.session, {})).toBe('gemini-current'); expect(value.request).not.toHaveBeenCalled();
});

test('saved unavailable model rejects before native request rather than selecting a fallback', async () => {
  const value = fixture(); await expect(configureAntigravity(value.session, { model: 'private missing model' })).rejects.toThrow('selection is unavailable');
  expect(value.request).not.toHaveBeenCalled(); expect(value.close).not.toHaveBeenCalled();
});

test.each(['rpc', 'mismatch', 'bad-catalog'])('unknown post-mutation state retires owner exactly once (%s)', async kind => {
  const value = fixture(); value.request.mockImplementation(async () => {
    if (kind === 'rpc') throw new Error('private credential details');
    return { configOptions: kind === 'mismatch' ? raw() : [] };
  });
  await expect(configureAntigravity(value.session, { effort: 'low' })).rejects.toThrow('session configuration failed');
  expect(value.close).toHaveBeenCalledTimes(1); expect(value.session.configOptions).toEqual([]);
});

test('model switch refreshes effort options instead of assuming another model supports prior values', async () => {
  const value = fixture(); value.request.mockImplementation(async () => ({ configOptions: [
    { ...raw()[0], currentValue: 'other' }, { ...raw()[1], currentValue: 'low', options: [{ value: 'low', name: 'Low' }] },
  ] }));
  await expect(configureAntigravity(value.session, { model: 'other', effort: 'high' })).rejects.toThrow('session configuration failed');
  expect(value.request).toHaveBeenCalledTimes(1);
  expect(value.close).toHaveBeenCalledTimes(1);
});

test('model-only switch uses returned per-model effort default and omission restores it after override', async () => {
  const value = fixture();
  value.request.mockImplementation(async (_method, params) => ({ configOptions: [
    { ...raw()[0], currentValue: params.configId === 'model' ? params.value : 'other' },
    { ...raw()[1], currentValue: params.configId === 'model' ? 'low' : params.value },
  ] }));
  expect(await configureAntigravity(value.session, { model: 'other' })).toBe('other');
  expect(value.session.configOptions[1].currentValue).toBe('low');
  await configureAntigravity(value.session, { model: 'other', effort: 'high' });
  await configureAntigravity(value.session, { model: 'other' });
  expect(value.session.configOptions[1].currentValue).toBe('low'); expect(value.close).not.toHaveBeenCalled();
});

test.each(['constructor', '__proto__', 'toString'])('opaque model %s owns its native effort default, not inherited object properties', async model => {
  const value = fixture(); value.current[0].options.push({ value: model, name: 'Opaque native model' });
  value.session.configOptions = antigravityConfigOptions(value.current);
  value.request.mockImplementation(async (_method, params) => ({ configOptions: [
    { ...value.current[0], currentValue: model }, { ...raw()[1], currentValue: params.configId === 'model' ? 'low' : params.value },
  ] }));
  expect(await configureAntigravity(value.session, { model })).toBe(model);
  expect(value.session.configOptions[1].currentValue).toBe('low');
  await configureAntigravity(value.session, { model, effort: 'high' });
  await configureAntigravity(value.session, { model });
  expect(value.session.configOptions[1].currentValue).toBe('low'); expect(value.close).not.toHaveBeenCalled();
});

test.each(['changed-model', 'missing-model'])('effort response must preserve model or retire native owner (%s)', async kind => {
  const value = fixture(); value.request.mockImplementation(async () => ({ configOptions: [
    ...(kind === 'missing-model' ? [] : [{ ...raw()[0], currentValue: 'other' }]), { ...raw()[1], currentValue: 'low' },
  ] }));
  await expect(configureAntigravity(value.session, { effort: 'low' })).rejects.toThrow('session configuration failed');
  expect(value.close).toHaveBeenCalledTimes(1); expect(value.session.configOptions).toEqual([]);
});

test('cleanup rejection stays a failure without leaking native cleanup details', async () => {
  const value = fixture(); value.request.mockRejectedValueOnce(new Error('private response'));
  value.close.mockRejectedValueOnce(new Error('private cleanup secret'));
  await expect(configureAntigravity(value.session, { effort: 'low' })).rejects.toThrow('Antigravity configuration cleanup failed');
});
