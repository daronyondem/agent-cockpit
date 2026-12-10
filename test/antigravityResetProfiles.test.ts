import { chooseUnavailableResetProfile, runnableResetProfiles, storedResetProfileUnavailable } from '../web/AgentCockpitWeb/src/chat/resetProfiles';

const antigravity = { id: 'saved', name: 'Saved Antigravity', harness: 'antigravity', authMode: 'server-configured' };
const unavailable = { ...antigravity, disabled: true };
const codex = { id: 'codex', name: 'Codex', harness: 'codex' };

test('Antigravity implementation status is not inferred from disabled state or a stale backend', () => {
  const profiles = [unavailable, codex];
  expect(storedResetProfileUnavailable(profiles, { cliProfileId: unavailable.id, backend: 'antigravity' })).toBe(true);
  expect(runnableResetProfiles(profiles)).toEqual([codex]);
  expect(storedResetProfileUnavailable(profiles, { cliProfileId: unavailable.id, backend: 'codex' })).toBe(true);
  expect(runnableResetProfiles([antigravity, codex])).toEqual([antigravity, codex]);
});

test('backend-only or deleted Antigravity identity is not mislabeled an unimplemented runtime', () => {
  expect(storedResetProfileUnavailable([codex], { backend: 'antigravity' })).toBe(true);
  expect(storedResetProfileUnavailable([codex], { cliProfileId: 'deleted', backend: 'antigravity' })).toBe(true);
  expect(runnableResetProfiles([unavailable])).toEqual([]);
  expect(runnableResetProfiles([{ ...antigravity, configDir: '/unsupported/isolation' }])).toEqual([]);
});

test('reset replacements exclude disabled and unconfigured profiles without changing other identities', () => {
  const cortex = { id: 'cortex', harness: 'cortex-code', cortexCode: { connection: 'fixture' } };
  expect(runnableResetProfiles([codex, { ...codex, id: 'off', disabled: true }, unavailable, { id: 'draft', harness: 'cortex-code' }, cortex]))
    .toEqual([codex, cortex]);
  expect(storedResetProfileUnavailable([codex], { cliProfileId: codex.id, backend: 'codex' })).toBe(false);
  expect(storedResetProfileUnavailable([codex], { cliProfileId: 'deleted', backend: 'codex' })).toBe(false);
});

test('a sole replacement still needs user confirmation; cancellation and invalid responses choose nothing', async () => {
  const choose = jest.fn<Promise<string | null>, [Array<{ id: string; label: string }>]>().mockResolvedValue(null);
  await expect(chooseUnavailableResetProfile([unavailable, codex], choose)).resolves.toBeNull();
  expect(choose).toHaveBeenCalledWith([{ id: codex.id, label: codex.name }]);
  choose.mockResolvedValue(unavailable.id);
  await expect(chooseUnavailableResetProfile([unavailable, codex], choose)).resolves.toBeNull();
  choose.mockResolvedValue(codex.id);
  await expect(chooseUnavailableResetProfile([unavailable, codex], choose)).resolves.toBe(codex);
  choose.mockClear();
  await expect(chooseUnavailableResetProfile([unavailable], choose)).resolves.toBeNull();
  expect(choose).not.toHaveBeenCalled();
});
