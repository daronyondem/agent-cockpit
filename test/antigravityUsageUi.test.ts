/** @jest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Usage } from '../src/contracts/responses';
import { isUsageCostUnavailable, usageTokenTotal } from '../src/contracts/usagePresentation';
import { loadFrontendModule, loadMobileModule } from './mobileModuleLoader';

const contract = { isUsageCostUnavailable, usageTokenTotal };
const react = { react: require('react'), 'react/jsx-runtime': require('react/jsx-runtime') };
const antigravity = loadFrontendModule('web/AgentCockpitWeb/src/chat/antigravityUsage.jsx', {
  ...react, '../../../../src/contracts/usagePresentation': contract,
});
const { getChipRenderer } = loadFrontendModule('web/AgentCockpitWeb/src/chip-renderers.jsx', {
  ...react, './usageProjection.ts': {}, './chat/grokBillingSection.jsx': {},
  './chat/cortexUsage.jsx': {}, './chat/antigravityUsage.jsx': antigravity, './chat/copilotUsage.jsx': {},
  '../../../src/contracts/usagePresentation': contract,
});
const { UsageBar } = loadMobileModule('usageBar.tsx', {
  ...react, './copilotUsage': {}, './appModel': loadMobileModule('appModel.ts'),
  '../../../src/contracts/usagePresentation': contract,
});
const stats = loadFrontendModule('web/AgentCockpitWeb/src/screens/usageStats.js', {
  '../../../../src/contracts/usagePresentation': contract,
});
const renderer = getChipRenderer('antigravity');
const usage: Usage = {
  inputTokens: 1200, outputTokens: 31, cacheReadTokens: 2300, cacheWriteTokens: 47,
  costUsd: 0, costSource: 'none', contextUsagePercentage: 12.5,
};
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); });
function values(selector: string) {
  return Array.from(container.querySelectorAll(selector)).map(node => node.textContent);
}

test('desktop Antigravity includes both cache buckets and separates occupancy from consumed tokens', async () => {
  expect(renderer.renderChipText(usage)).toBe('12.50% context · 3.6k tokens · cost n/a');
  await act(async () => root.render(renderer.renderTooltipCard(usage)));
  expect(values('.tt-kv span')).toEqual(['Context', 'Fresh input', 'Output', 'Cache read', 'Cache write', 'Cost', 'Estimated Cost']);
  expect(values('.tt-kv b')).toEqual(['12.50%', '1,200', '31', '2,300', '47', 'n/a', 'n/a']);
  expect(container.querySelector<HTMLElement>('.tt-bar i')!.style.width).toBe('12.5%');
  expect(container.textContent).toContain('Antigravity pricing is unavailable. Costs exclude unpriced Antigravity usage.');
  expect(container.textContent).not.toMatch(/Snowflake|CoCo/);
  const cached = { ...usage, inputTokens: 0, outputTokens: 0 };
  expect(renderer.renderChipText(cached)).toBe('12.50% context · 2.3k tokens · cost n/a');
  expect(renderer.renderChipText({ ...usage, contextUsagePercentage: 90 })).toBe('90.00% context · 3.6k tokens · cost n/a');
});

test.each([undefined, 0])('desktop retains %s context without inventing occupancy', async context => {
  const snapshot = { ...usage, contextUsagePercentage: context };
  await act(async () => root.render(renderer.renderTooltipCard(snapshot)));
  expect(values('.tt-kv b')[0]).toBe(context === undefined ? 'n/a' : '0.00%');
  expect(renderer.renderChipText(snapshot)).toBe(context === undefined
    ? '3.6k tokens · cost n/a' : '0.00% context · 3.6k tokens · cost n/a');
  if (context === undefined) expect(container.querySelector('.tt-bar')).toBeNull();
  else expect(container.querySelector<HTMLElement>('.tt-bar i')!.style.width).toBe('0%');
});

test('mobile Antigravity shows exact totals and its own four-counter breakdown', async () => {
  await act(async () => root.render(createElement(UsageBar, { usage, backend: 'antigravity' })));
  expect(values('.usage-value')).toEqual(['3,578', 'n/a', 'n/a', '13%']);
  expect(values('.usage-breakdown dt')).toEqual(['Fresh input', 'Output', 'Cache read', 'Cache write']);
  expect(values('.usage-breakdown dd')).toEqual(['1,200', '31', '2,300', '47']);
  expect(container.querySelector('summary')!.textContent).toBe('Token breakdown');
  expect(container.textContent).toContain('Antigravity pricing is unavailable. Costs exclude unpriced Antigravity usage.');
  expect(container.textContent).not.toMatch(/Snowflake|CoCo/);
  await act(async () => root.render(createElement(UsageBar, { backend: 'antigravity' })));
  expect(container.textContent).toBe('');
});

test.each([undefined, 0])('mobile retains %s context without a fabricated minimum bar', async context => {
  await act(async () => root.render(createElement(UsageBar, {
    usage: { ...usage, contextUsagePercentage: context }, backend: 'antigravity',
  })));
  expect(values('.usage-value')).toEqual(['3,578', 'n/a', 'n/a', context === undefined ? 'n/a' : '0.0%']);
  const tracks = container.querySelectorAll<HTMLElement>('.usage-track i');
  expect(tracks[0].style.width).toBe('0%');
  expect(tracks[3].style.width).toBe('0%');
});

test('reported zero remains distinct from unavailable Antigravity pricing on both clients', async () => {
  const reported = { ...usage, costSource: 'reported' as const };
  expect(isUsageCostUnavailable(usage, 'antigravity')).toBe(true);
  expect(isUsageCostUnavailable(reported, 'antigravity')).toBe(false);
  expect(renderer.renderChipText(reported)).toBe('12.50% context · 3.6k tokens');
  await act(async () => root.render(renderer.renderTooltipCard(reported)));
  expect(values('.tt-kv b').slice(-2)).toEqual(['$0.0000', '$0']);
  await act(async () => root.render(createElement(UsageBar, { usage: reported, backend: 'antigravity' })));
  expect(values('.usage-value').slice(1, 3)).toEqual(['$0.0000', '$0']);
});

test('explicit reported prices and rounded estimates keep their existing display semantics', async () => {
  const reported = { ...usage, costUsd: 0.1234, costSource: 'reported' as const };
  expect(renderer.renderChipText(reported)).toContain('$0.1234');
  await act(async () => root.render(renderer.renderTooltipCard(reported)));
  expect(values('.tt-kv b').slice(-2)).toEqual(['$0.1234', '$0']);
  await act(async () => root.render(createElement(UsageBar, { usage: reported, backend: 'antigravity' })));
  expect(values('.usage-value').slice(1, 3)).toEqual(['$0.1234', '$0']);
  const estimated = { ...usage, estimatedCostUsd: 1.23, costSource: 'estimated' as const };
  expect(renderer.renderChipText(estimated)).toContain('est $2');
  await act(async () => root.render(renderer.renderTooltipCard(estimated)));
  expect(values('.tt-kv b').slice(-2)).toEqual(['$0.0000', '$2']);
  await act(async () => root.render(createElement(UsageBar, { usage: estimated, backend: 'antigravity' })));
  expect(values('.usage-value').slice(1, 3)).toEqual(['$0.0000', '$2']);
});

test('zero token counts keep separate context and unavailable prices', async () => {
  const empty = { ...usage, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  expect(renderer.renderChipText(empty)).toBe('12.50% context · 0 tokens · cost n/a');
  await act(async () => root.render(renderer.renderTooltipCard(empty)));
  expect(values('.tt-kv b')).toEqual(['12.50%', '0', '0', '0', '0', 'n/a', 'n/a']);
  await act(async () => root.render(createElement(UsageBar, { usage: empty, backend: 'antigravity' })));
  expect(values('.usage-value')).toEqual(['0', 'n/a', 'n/a', '13%']);
  expect(values('.usage-breakdown dd')).toEqual(['0', '0', '0', '0']);
});

test('mixed reloaded ledgers retain exact known costs and unpriced Antigravity totals without summing context', () => {
  const unpriced = { backend: 'antigravity', model: 'native-model', usage };
  const known = { backend: 'codex', model: 'gpt-6', usage: {
    ...usage, costUsd: 0.1254, costSource: 'reported', estimatedCostUsd: 1.25,
  } };
  const days = [
    { date: '2026-11-16', records: [unpriced, known, { ...known, pricingTier: 'priority' }] },
    { date: '2026-11-17', records: [unpriced] },
  ];
  const reloaded = JSON.parse(JSON.stringify(days));
  const totals = stats.totalsFor(reloaded);
  expect(totals).toEqual({
    inputTokens: 4800, outputTokens: 124, cacheReadTokens: 9200, cacheWriteTokens: 188,
    costUsd: 0.2508, estimatedCostUsd: 2.5, hasUnpricedUsage: true,
  });
  expect(usageTokenTotal(totals)).toBe(14312);
  expect(totals).not.toHaveProperty('contextUsagePercentage');
  expect(totals).toEqual(stats.totalsFor(days));
  const rows = stats.aggregatePerModel(reloaded);
  expect(rows).toEqual(stats.aggregatePerModel(days));
  expect(rows).toHaveLength(3);
  expect(rows.find((row: any) => row.backend === 'antigravity')).toMatchObject({
    inputTokens: 2400, outputTokens: 62, cacheReadTokens: 4600, cacheWriteTokens: 94,
    costUsd: 0, estimatedCostUsd: 0, hasUnpricedUsage: true,
  });
  expect(rows.filter((row: any) => row.backend === 'codex').every((row: any) => !row.hasUnpricedUsage)).toBe(true);
  const reportedZero = { ...unpriced, usage: { ...usage, costSource: 'reported' } };
  expect(stats.totalsFor([{ date: '2026-11-17', records: [reportedZero] }]).hasUnpricedUsage).toBe(false);
  expect(stats.totalsFor([]).hasUnpricedUsage).toBe(false);
});
