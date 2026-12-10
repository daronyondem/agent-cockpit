const { cliProfileAuthStateLabel } = require('../web/AgentCockpitWeb/src/screens/cliProfileAuthState.js') as {
  cliProfileAuthStateLabel: (state?: unknown) => string;
};

test('distinguishes installed, authenticated and catalog-denied profile checks', () => {
  expect(cliProfileAuthStateLabel({ kind: 'check', result: { authenticated: null, status: 'ok' } })).toBe('ok');
  expect(cliProfileAuthStateLabel({ kind: 'check', result: { authenticated: false, status: 'not-authenticated' } })).toBe('not authenticated');
  expect(cliProfileAuthStateLabel({ kind: 'check', result: { authenticated: true, modelsAvailable: false, status: 'ok' } })).toBe('authenticated · catalog unavailable');
  expect(cliProfileAuthStateLabel({ kind: 'check', result: { authenticated: true, modelsAvailable: true, status: 'ok' } })).toBe('authenticated');
});

test.each(['error', 'unsupported', 'unavailable'])('status %s takes precedence over a contradictory authenticated flag', status => {
  expect(cliProfileAuthStateLabel({ kind: 'check', result: { status, authenticated: true, modelsAvailable: false } })).toBe(status);
});

test('Antigravity signed-out labels require the verified authentication-required reason', () => {
  for (const result of [
    { harness: 'antigravity', status: 'not-authenticated', authenticated: false },
    { status: 'not-authenticated', authenticated: null, antigravity: { reason: 'request-failed' } },
    { status: 'ok', authenticated: null, antigravity: { reason: 'configuration-unavailable' } },
  ]) expect(cliProfileAuthStateLabel({ kind: 'check', result })).toBe('authentication unknown');
  expect(cliProfileAuthStateLabel({ kind: 'check', result: { status: 'not-authenticated', authenticated: false, antigravity: { reason: 'authentication-required' } } })).toBe('not authenticated');
});

test('retains pending, job and transport-error labels', () => {
  expect(cliProfileAuthStateLabel()).toBe('not checked');
  expect(cliProfileAuthStateLabel({ message: 'Checking' })).toBe('Checking');
  expect(cliProfileAuthStateLabel({ error: 'Network failed' })).toBe('error');
  expect(cliProfileAuthStateLabel({ job: { status: 'running' } })).toBe('running');
  expect(cliProfileAuthStateLabel({ status: 'cancelled' })).toBe('cancelled');
});
