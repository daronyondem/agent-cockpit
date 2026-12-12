import { BUILTIN_USAGE_PRICING_CATALOG, validateUsagePricingCatalog } from '../src/services/usagePricing/catalog';
import { applyCostEstimate, estimateUsageCost, findPricingEntry, providerForBackend } from '../src/services/usagePricing/estimator';
import type { UsagePricingEntry } from '../src/services/usagePricing/types';

const baseUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
};

describe('usage pricing catalog', () => {
  test('loads the built-in JSON catalog', () => {
    expect(BUILTIN_USAGE_PRICING_CATALOG.schemaVersion).toBe(1);
    expect(BUILTIN_USAGE_PRICING_CATALOG.currency).toBe('USD');
    expect(BUILTIN_USAGE_PRICING_CATALOG.entries.length).toBeGreaterThan(0);
  });

  test('rejects malformed catalogs', () => {
    expect(() => validateUsagePricingCatalog({ schemaVersion: 1, currency: 'USD', version: 'x', entries: [{ id: 'bad' }] })).toThrow(/provider/);
  });

  test('rejects incomplete long-context token pricing', () => {
    expect(() => validateUsagePricingCatalog({
      schemaVersion: 1,
      currency: 'USD',
      version: 'x',
      entries: [{
        id: 'bad-long-context',
        provider: 'openai',
        modelPattern: 'gpt-test',
        unit: 'tokens',
        sourceUrl: 'test',
        verifiedAt: '2026-09-04',
        effectiveDate: '2026-09-04',
        ratesPerMillion: { input: 1, output: 2 },
        longContextThresholdTokens: 272_000,
      }],
    })).toThrow(/longContextRatesPerMillion/);
  });
});

describe('usage cost estimator', () => {
  test('maps known backends to pricing providers', () => {
    expect(providerForBackend('codex')).toBe('openai');
    expect(providerForBackend('claude-code')).toBe('anthropic');
    expect(providerForBackend('claude-code-interactive')).toBe('anthropic');
    expect(providerForBackend('kiro')).toBe('kiro');
    expect(providerForBackend('unknown')).toBeNull();
    expect(providerForBackend('copilot')).toBeNull();
  });

  test('does not apply Claude or OpenAI API pricing to Copilot subscription tokens', () => {
    for (const model of ['claude-sonnet-5.5', 'gpt-6.1-sol']) {
      expect(estimateUsageCost({
        backend: 'copilot', model,
        usage: { ...baseUsage, inputTokens: 100_000, outputTokens: 10_000, credits: 2 },
      })).toEqual({ estimatedCostUsd: 0, costSource: 'none' });
    }
  });

  test('prefers provider-reported nonzero cost', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.5',
      usage: { ...baseUsage, inputTokens: 1_000_000, costUsd: 0.25 },
    });
    expect(estimate).toEqual({ estimatedCostUsd: 0, costSource: 'reported' });
  });

  test('estimates OpenAI token cost from input, cached input, and output', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.5',
      pricedAt: '2026-05-20T00:00:00.000Z',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 2_000_000, outputTokens: 500_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(21);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-5.5',
      currency: 'USD',
      unit: 'tokens',
    });
  });

  test('uses OpenAI priority pricing when a pricing tier is supplied', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.5',
      pricingTier: 'priority',
      pricedAt: '2026-05-20T00:00:00.000Z',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 2_000_000, outputTokens: 500_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(52.5);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-5.5',
      pricingTier: 'priority',
      pricingEntryId: 'openai-gpt-5.5-priority',
      sourceUrl: 'https://openai.com/api-priority-processing/',
    });
  });

  test.each([
    ['gpt-6.3-astra', 8, 0.4, 10, 40],
    ['gpt-6.2-sol', 2, 0.1, 2.5, 10],
    ['gpt-6.2-astra', 8, 0.4, 10, 40],
    ['gpt-6.1-terra', 1, 0.05, 1.25, 5],
  ] as const)('estimates %s Standard and Fast above and below the long-context boundary', (
    model, input, cachedInput, cacheWrite, output,
  ) => {
    for (const pricingTier of [undefined, 'priority']) {
      const tierMultiplier = pricingTier ? 2 : 1;
      for (const longContext of [false, true]) {
        const inputMultiplier = tierMultiplier * (longContext ? 2 : 1);
        const outputMultiplier = tierMultiplier * (longContext ? 1.5 : 1);
        const estimate = estimateUsageCost({
          backend: 'codex',
          model,
          pricingTier,
          usage: {
            ...baseUsage,
            inputTokens: longContext ? 172_001 : 172_000,
            cacheReadTokens: 50_000,
            cacheWriteTokens: 50_000,
            outputTokens: 1_000,
          },
        });
        expect(estimate.costSource).toBe('estimated');
        expect(estimate.costSnapshot?.ratesPerMillion).toEqual({
          input: input * inputMultiplier,
          cachedInput: cachedInput * inputMultiplier,
          cacheWrite: cacheWrite * inputMultiplier,
          output: output * outputMultiplier,
        });
        expect(estimate.costSnapshot?.longContextThresholdTokens).toBe(longContext ? 272_000 : undefined);
      }
    }
  });

  test('estimates GPT-6 Astra short-context token cost', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-6-astra',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        cacheReadTokens: 100_000,
        cacheWriteTokens: 50_000,
        outputTokens: 10_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(2.225);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-6-astra',
      pricingEntryId: 'openai-gpt-6-astra-standard',
      ratesPerMillion: {
        input: 10,
        cachedInput: 1,
        cacheWrite: 12.5,
        output: 50,
      },
    });
    expect(estimate.costSnapshot?.longContextThresholdTokens).toBeUndefined();
  });

  test('estimates GPT-6 Astra long-context token cost for the full request', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-6-astra',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        cacheReadTokens: 200_000,
        outputTokens: 20_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(3.9);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-6-astra',
      pricingEntryId: 'openai-gpt-6-astra-standard',
      longContextThresholdTokens: 272_000,
      ratesPerMillion: {
        input: 20,
        cachedInput: 2,
        cacheWrite: 25,
        output: 75,
      },
    });
  });

  test('uses GPT-6 Astra Fast pricing when Codex Fast requests the priority tier', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-6-astra',
      pricingTier: 'priority',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        cacheReadTokens: 200_000,
        cacheWriteTokens: 100_000,
        outputTokens: 10_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(11.3);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-6-astra',
      pricingTier: 'priority',
      pricingEntryId: 'openai-gpt-6-astra-priority',
      sourceUrl: 'https://developers.openai.com/api/docs/pricing',
      longContextThresholdTokens: 272_000,
      ratesPerMillion: {
        input: 40,
        cachedInput: 4,
        cacheWrite: 50,
        output: 150,
      },
    });
  });

  test('estimates GPT-6.1 Sol token cost with cache writes', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-6.1-sol',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        cacheReadTokens: 100_000,
        cacheWriteTokens: 50_000,
        outputTokens: 10_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(0.435);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-6.1-sol',
      pricingEntryId: 'openai-gpt-6.1-sol-standard',
      ratesPerMillion: {
        input: 2,
        cachedInput: 0.1,
        cacheWrite: 2.5,
        output: 10,
      },
    });
  });

  test('estimates legacy GPT-6 Sol token cost', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-6-sol',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        cacheReadTokens: 100_000,
        cacheWriteTokens: 50_000,
        outputTokens: 10_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(0.445);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('openai-gpt-6-sol-standard');
  });

  test('uses GPT-6 Luna Fast pricing when Codex Fast requests the priority tier', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-6-luna',
      pricingTier: 'priority',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        cacheReadTokens: 200_000,
        cacheWriteTokens: 100_000,
        outputTokens: 10_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(0.113);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-6-luna',
      pricingTier: 'priority',
      pricingEntryId: 'openai-gpt-6-luna-priority',
      longContextThresholdTokens: 272_000,
      ratesPerMillion: {
        input: 0.4,
        cachedInput: 0.04,
        cacheWrite: 0.5,
        output: 1.5,
      },
    });
  });

  test('estimates GPT-5.6 Sol token cost with cache writes', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.6-sol',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        cacheReadTokens: 100_000,
        cacheWriteTokens: 50_000,
        outputTokens: 10_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(0.89);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-5.6-sol',
      pricingEntryId: 'openai-gpt-5.6-sol-standard',
      ratesPerMillion: {
        input: 4,
        cachedInput: 0.4,
        cacheWrite: 5,
        output: 20,
      },
    });
  });

  test('uses GPT-5.6 Priority pricing when Codex Fast requests the priority tier', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.6-luna',
      pricingTier: 'priority',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        cacheReadTokens: 100_000,
        cacheWriteTokens: 50_000,
        outputTokens: 10_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(0.093);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-5.6-luna',
      pricingTier: 'priority',
      pricingEntryId: 'openai-gpt-5.6-luna-priority',
      sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-5.6-luna',
    });
  });

  test('estimates Daybreak Blue alias pricing from its current underlying model', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-daybreak-blue-latest',
      pricedAt: '2026-09-29T00:00:00.000Z',
      usage: {
        ...baseUsage,
        inputTokens: 100_000,
        outputTokens: 10_000,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(0.6);
    expect(estimate.costSnapshot).toMatchObject({
      provider: 'openai',
      model: 'gpt-daybreak-blue-latest',
      pricingEntryId: 'openai-gpt-daybreak-blue-latest-standard',
      ratesPerMillion: {
        input: 4,
        cachedInput: 0.4,
        cacheWrite: 5,
        output: 20,
      },
    });
  });

  test('matches more specific model patterns before broad patterns', () => {
    const entry = findPricingEntry(BUILTIN_USAGE_PRICING_CATALOG.entries, 'openai', 'gpt-5.4-mini');
    expect(entry?.id).toBe('openai-gpt-5.4-mini-standard');
  });

  test('matches more specific model patterns within a pricing tier', () => {
    const entry = findPricingEntry(BUILTIN_USAGE_PRICING_CATALOG.entries, 'openai', 'gpt-5.4-mini', 'priority');
    expect(entry?.id).toBe('openai-gpt-5.4-mini-priority');
  });

  test('estimates Claude cache write and cache read cost', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-sonnet-4-6',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(22.05);
  });

  test('uses current Opus 4.8 pricing instead of deprecated Opus 4 pricing', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-opus-4-8',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(30);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-opus-4.8-family');
  });

  test('uses Opus 5 pricing for the Claude Code 1M model id', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-opus-5[1m]',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(36.75);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-opus-5-family');
  });

  test('uses Opus 5.5 pricing before the broader Opus 5 glob', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-opus-5-5[1m]',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(29.2);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-opus-5.5-family');
  });

  test('uses permanent standard Sonnet 5 pricing', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-sonnet-5',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(14.7);
    expect(estimate.costSnapshot).toMatchObject({
      pricingEntryId: 'anthropic-claude-sonnet-5-family',
      effectiveDate: '2026-06-30',
      verifiedAt: '2026-12-11',
      ratesPerMillion: {
        input: 2,
        cachedInput: 0.2,
        cacheWrite: 2.5,
        output: 10,
      },
    });
  });

  test('preserves historical Sonnet 5 estimate and costSnapshot', () => {
    const historicalSnapshot = {
      catalogVersion: '2026-11-12',
      pricedAt: '2026-11-12T00:00:00.000Z',
      provider: 'anthropic' as const,
      model: 'claude-sonnet-5',
      pricingEntryId: 'anthropic-claude-sonnet-5-introductory',
      sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing',
      verifiedAt: '2026-07-24',
      effectiveDate: '2026-06-30',
      currency: 'USD' as const,
      unit: 'tokens' as const,
      ratesPerMillion: {
        input: 3,
        cachedInput: 0.3,
        cacheWrite: 3.75,
        output: 15,
      },
    };
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-sonnet-5',
      usage: {
        ...baseUsage,
        costSource: 'estimated',
        estimatedCostUsd: 22.05,
        costSnapshot: historicalSnapshot,
      },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBe(22.05);
    expect(estimate.costSnapshot).toEqual(historicalSnapshot);
  });

  test('uses Sonnet 5.5 pricing before the broader Sonnet 5 glob', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-sonnet-5-5',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(14.6);
    expect(estimate.costSnapshot).toMatchObject({
      pricingEntryId: 'anthropic-claude-sonnet-5.5-family',
      effectiveDate: '2026-10-07',
      ratesPerMillion: { cachedInput: 0.1 },
    });
  });

  test('uses Opus 5 pricing for Bedrock inference profile ids', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'global.anthropic.claude-opus-5',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(30);
    expect(estimate.costSnapshot?.model).toBe('global.anthropic.claude-opus-5');
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-opus-5-family');
  });

  test('uses Fable 5 pricing', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-fable-5',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(60);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-fable-5-family');
  });

  test('uses Fable 5.2 pricing before the broader Fable 5 glob and for Bedrock inference profile ids', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-fable-5-2',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(58.2);
    expect(estimate.costSnapshot).toMatchObject({
      pricingEntryId: 'anthropic-claude-fable-5.2-family',
      effectiveDate: '2026-11-09',
      ratesPerMillion: {
        input: 8,
        cachedInput: 0.2,
        cacheWrite: 10,
        output: 40,
      },
    });

    const bedrockEstimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'global.anthropic.claude-fable-5-2',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(bedrockEstimate.costSource).toBe('estimated');
    expect(bedrockEstimate.estimatedCostUsd).toBeCloseTo(48);
    expect(bedrockEstimate.costSnapshot?.model).toBe('global.anthropic.claude-fable-5-2');
    expect(bedrockEstimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-fable-5.2-family');
  });

  test('uses Fable 5.1 pricing before the broader Fable 5 glob', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-fable-5-1',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(72.75);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-fable-5.1-family');
  });

  test('uses Fable 5 pricing for Bedrock inference profile ids', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'global.anthropic.claude-fable-5',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(60);
    expect(estimate.costSnapshot?.model).toBe('global.anthropic.claude-fable-5');
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-fable-5-family');
  });

  test('uses current Opus 4.6 pricing instead of deprecated Opus 4 pricing', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-opus-4-6',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(30);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-opus-4.6-family');
  });

  test('uses current Opus pricing for Bedrock inference profile ARNs', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'arn:aws:bedrock:us-west-2:123456789012:inference-profile/global.anthropic.claude-opus-4-8',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(30);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-opus-4.8-family');
  });

  test('retains deprecated Opus 4.1 pricing for older Opus ids', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-opus-4-1-20250805',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(90);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-opus-4.1-family');
  });

  test('uses Haiku 5.5 short- and long-context pricing around the 100k prompt threshold', () => {
    const shortEstimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-haiku-5-5',
      usage: { ...baseUsage, inputTokens: 50_000, cacheReadTokens: 25_000, cacheWriteTokens: 25_000, outputTokens: 100_000 },
    });
    expect(shortEstimate.costSource).toBe('estimated');
    expect(shortEstimate.estimatedCostUsd).toBeCloseTo(0.058375);
    expect(shortEstimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-haiku-5.5-family');
    expect(shortEstimate.costSnapshot?.longContextThresholdTokens).toBeUndefined();
    expect(shortEstimate.costSnapshot?.ratesPerMillion).toEqual({
      input: 0.1,
      cachedInput: 0.01,
      cacheWrite: 0.125,
      output: 0.5,
    });

    const longEstimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-haiku-5-5',
      usage: { ...baseUsage, inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(longEstimate.costSource).toBe('estimated');
    expect(longEstimate.estimatedCostUsd).toBeCloseTo(3.675);
    expect(longEstimate.costSnapshot).toMatchObject({
      pricingEntryId: 'anthropic-claude-haiku-5.5-family',
      effectiveDate: '2026-10-07',
      longContextThresholdTokens: 100_000,
      ratesPerMillion: {
        input: 0.5,
        cachedInput: 0.05,
        cacheWrite: 0.625,
        output: 2.5,
      },
    });
  });

  test('uses current Haiku 4.5 pricing before legacy Haiku pricing', () => {
    const estimate = estimateUsageCost({
      backend: 'claude-code',
      model: 'claude-haiku-4-5',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(6);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('anthropic-claude-haiku-4.5-family');
  });

  test('estimates Kiro credits using overage value', () => {
    const estimate = estimateUsageCost({
      backend: 'kiro',
      model: 'auto',
      usage: { ...baseUsage, credits: 2.5 },
    });
    expect(estimate.costSource).toBe('estimated');
    expect(estimate.estimatedCostUsd).toBeCloseTo(0.1);
  });

  test('returns no estimate when no pricing entry matches', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'unknown-model',
      usage: { ...baseUsage, inputTokens: 10_000 },
    });
    expect(estimate).toEqual({ estimatedCostUsd: 0, costSource: 'none' });
  });

  test('does not infer pricing for unknown mini variants from broad model prefixes', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.5-mini',
      usage: { ...baseUsage, inputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('none');
  });

  test('does not infer API pricing for Codex Spark research preview', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.3-codex-spark',
      usage: { ...baseUsage, inputTokens: 1_000_000 },
    });
    expect(estimate.costSource).toBe('none');
  });

  test('applies estimate fields to usage without mutating the source object', () => {
    const source = { ...baseUsage, outputTokens: 1_000_000 };
    const priced = applyCostEstimate('codex', 'gpt-5.5', source, '2026-05-20T00:00:00.000Z');
    expect(source).toEqual({ ...baseUsage, outputTokens: 1_000_000 });
    expect(priced.estimatedCostUsd).toBeCloseTo(30);
    expect(priced.costSource).toBe('estimated');
  });

  test('does not persist zero estimated cost fields for reported or unpriced usage', () => {
    const reported = applyCostEstimate('codex', 'gpt-5.5', {
      ...baseUsage,
      costUsd: 0.42,
    });
    expect(reported.costSource).toBe('reported');
    expect(reported.estimatedCostUsd).toBeUndefined();
    expect(reported.costSnapshot).toBeUndefined();

    const unpriced = applyCostEstimate('codex', 'unknown-model', { ...baseUsage, inputTokens: 1000 });
    expect(unpriced.costSource).toBe('none');
    expect(unpriced.estimatedCostUsd).toBeUndefined();
  });

  test('supports explicit override entries passed by callers', () => {
    const override: UsagePricingEntry = {
      id: 'override',
      provider: 'openai',
      modelPattern: 'gpt-5.5',
      unit: 'tokens',
      sourceUrl: 'user',
      verifiedAt: '2026-05-20',
      effectiveDate: '2026-05-20',
      ratesPerMillion: { input: 1, cachedInput: 0.1, output: 2 },
    };
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.5',
      usage: { ...baseUsage, inputTokens: 1_000_000, outputTokens: 1_000_000 },
      catalogVersion: 'override-v1',
      entries: [override, ...BUILTIN_USAGE_PRICING_CATALOG.entries],
    });
    expect(estimate.estimatedCostUsd).toBeCloseTo(3);
    expect(estimate.costSnapshot?.pricingEntryId).toBe('override');
    expect(estimate.costSnapshot?.catalogVersion).toBe('override-v1');
  });

  test('preserves an existing persisted estimate', () => {
    const estimate = estimateUsageCost({
      backend: 'codex',
      model: 'gpt-5.5',
      usage: { ...baseUsage, costSource: 'estimated', estimatedCostUsd: 12.34 },
    });
    expect(estimate).toEqual({ costSource: 'estimated', estimatedCostUsd: 12.34 });
  });
});
