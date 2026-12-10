/** @jest-environment jsdom */
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { loadFrontendModule } from './mobileModuleLoader';
const response = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
function deferred(){ let resolve!: (value: any) => void, reject!: (error: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

test.each([false, true])('invalidated metadata cannot repopulate the cache or erase a newer request (old failure=%s)', async failure => {
  const old = deferred(), next = deferred(); let count = 0;
  const fetch = jest.fn((url: string) => {
    if (url.endsWith('/csrf-token')) return Promise.resolve(response({ csrfToken: 'fixture' }));
    if (url.endsWith('/settings')) return Promise.resolve(response({ cliProfiles: [] }));
    count++; return count === 1 ? old.promise : next.promise;
  });
  const { AgentApi } = loadFrontendModule('web/AgentCockpitWeb/src/api.js', {}, { window, fetch, CustomEvent, URLSearchParams, FormData });
  const first = AgentApi.getCliProfileMetadata('cortex');
  await AgentApi.settings.save({});
  const second = AgentApi.getCliProfileMetadata('cortex');
  if (failure) { old.reject(new Error('old')); await expect(first).rejects.toThrow('old'); }
  else { old.resolve(response({ backend: { id: 'cortex-code', label: 'STALE' } })); expect(await first).toBeNull(); }
  const duplicate = AgentApi.getCliProfileMetadata('cortex'); expect(count).toBe(2);
  next.resolve(response({ backend: { id: 'cortex-code', label: 'CURRENT' } }));
  expect(await second).toMatchObject({ label: 'CURRENT' }); expect(await duplicate).toMatchObject({ label: 'CURRENT' });
  expect(await AgentApi.getCliProfileMetadata('cortex')).toMatchObject({ label: 'CURRENT' }); expect(count).toBe(2);
});

test.each([false, true])('invalidated model-scoped requests retain tuple/promise ownership (old failure=%s)', async failure => {
  const old = deferred(), next = deferred(), other = deferred(); let count = 0;
  const fetch = jest.fn((url: string) => {
    if (url.endsWith('/csrf-token')) return Promise.resolve(response({ csrfToken: 'fixture' }));
    if (url.endsWith('/test')) return Promise.resolve(response({ result: { authenticated: true } }));
    count++; return count === 1 ? old.promise : count === 2 ? next.promise : other.promise;
  });
  const { AgentApi } = loadFrontendModule('web/AgentCockpitWeb/src/api.js', {}, { window, fetch, CustomEvent, URLSearchParams, FormData });
  const first = AgentApi.getCliProfileMetadata('antigravity', 'model-a');
  await AgentApi.settings.testCliProfile('antigravity');
  const second = AgentApi.getCliProfileMetadata('antigravity', 'model-a');
  const distinct = AgentApi.getCliProfileMetadata('antigravity', 'model-b');
  other.resolve(response({ backend: { id: 'antigravity', label: 'OTHER' } })); await distinct;
  if (failure) { old.reject(new Error('old')); await expect(first).rejects.toThrow('old'); }
  else { old.resolve(response({ backend: { id: 'antigravity', label: 'STALE' } })); expect(await first).toBeNull(); }
  const duplicate = AgentApi.getCliProfileMetadata('antigravity', 'model-a'); expect(count).toBe(3);
  next.resolve(response({ backend: { id: 'antigravity', label: 'CURRENT' } }));
  expect(await second).toMatchObject({ label: 'CURRENT' }); expect(await duplicate).toMatchObject({ label: 'CURRENT' });
  expect(await AgentApi.getCliProfileMetadata('antigravity', 'model-a')).toMatchObject({ label: 'CURRENT' });
  expect(await AgentApi.getCliProfileMetadata('antigravity', 'model-b')).toMatchObject({ label: 'OTHER' }); expect(count).toBe(3);
});

test('a profile test without settings invalidates hook baseline and model catalogs and rejects old hook completions', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const old = deferred(), next = deferred(); let selectedCalls = 0;
  const fetch = jest.fn((url: string) => {
    const request = new URL(url);
    if (request.pathname.endsWith('/csrf-token')) return Promise.resolve(response({ csrfToken: 'fixture' }));
    if (request.pathname.endsWith('/test')) return Promise.resolve(response({ result: { authenticated: true } }));
    if (request.searchParams.get('model') === 'selected') return ++selectedCalls === 1 ? old.promise : next.promise;
    return Promise.resolve(response({ backend: { id: 'antigravity', label: selectedCalls ? 'NEW baseline' : 'OLD baseline' } }));
  });
  const { AgentApi } = loadFrontendModule('web/AgentCockpitWeb/src/api.js', {}, { window, fetch, CustomEvent, URLSearchParams, FormData });
  const { useProfileBackends } = loadFrontendModule('web/AgentCockpitWeb/src/useProfileBackends.js', {
    react: require('react'), './api.js': { AgentApi },
  }, { window });
  const modelKey = JSON.stringify(['profile', 'selected']);
  function Harness() {
    const [catalogs, load] = useProfileBackends();
    useEffect(() => { load('profile'); load('profile', modelKey, false, 'selected'); }, [load]);
    return createElement('pre', null, JSON.stringify(catalogs));
  }
  const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(Harness)));
    expect(selectedCalls).toBe(1);
    await act(async () => AgentApi.settings.testCliProfile('profile'));
    expect(selectedCalls).toBe(2);
    await act(async () => old.resolve(response({ backend: { id: 'antigravity', label: 'STALE selected' } })));
    expect(container.textContent).not.toContain('STALE');
    await act(async () => next.resolve(response({ backend: { id: 'antigravity', label: 'CURRENT selected' } })));
    const catalogs = JSON.parse(container.textContent);
    expect(catalogs.profile.label).toBe('NEW baseline'); expect(catalogs[modelKey].label).toBe('CURRENT selected');
    expect(fetch.mock.calls.filter(([url]: [string]) => new URL(url).pathname.endsWith('/metadata'))).toHaveLength(4);
  } finally { await act(async () => root.unmount()); container.remove(); }
});
