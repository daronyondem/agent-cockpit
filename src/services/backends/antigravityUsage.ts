import type { AntigravityUsageCounters, UsageEvent } from '../../types';
import { antigravityRecord, isValidAntigravityVersion } from './antigravityProtocol';

const FIELDS = ['inputTokens', 'outputTokens', 'cachedReadTokens', 'cachedWriteTokens', 'thoughtTokens', 'totalTokens'] as const;
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** ACP v1.5.9 only: cache is separate input, thoughts overlap output. */
export function antigravityUsageCounters(value: unknown): AntigravityUsageCounters | null {
  const raw = antigravityRecord(value);
  if (!FIELDS.every(field => count(raw[field]))) return null;
  const usage = Object.fromEntries(FIELDS.map(field => [field, raw[field]])) as unknown as AntigravityUsageCounters;
  const sum = usage.inputTokens + usage.outputTokens + usage.cachedReadTokens + usage.cachedWriteTokens;
  if (!Number.isSafeInteger(sum) || sum !== usage.totalTokens || usage.thoughtTokens > usage.outputTokens) return null;
  return usage;
}

/** One generation-owned prompt contribution; never subtract ACP turn-local totals. */
export class AntigravityTurnUsage {
  private finalized = false;
  private context?: { used: number; size: number };

  constructor(private readonly generation: symbol, private readonly version: string, private readonly model?: string) {}

  snapshot(value: unknown, generation: symbol): void {
    if (this.finalized || generation !== this.generation) return;
    const raw = antigravityRecord(value);
    if (count(raw.used) && count(raw.size) && raw.size > 0 && raw.used <= raw.size) this.context = { used: raw.used, size: raw.size };
    else this.context = undefined;
  }

  complete(value: unknown, generation: symbol): UsageEvent | null {
    if (this.finalized || generation !== this.generation) return null;
    this.finalized = true;
    if (!isValidAntigravityVersion(this.version)) return null;
    const native = antigravityRecord(value);
    if (native.stopReason !== 'end_turn') return null;
    const usage = antigravityUsageCounters(native.usage);
    if (!usage) return null;
    return { type: 'usage', ...(this.model ? { model: this.model } : {}), usage: {
      inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cachedReadTokens, cacheWriteTokens: usage.cachedWriteTokens,
      costUsd: 0, costSource: 'none',
      ...(this.context ? { contextUsagePercentage: this.context.used / this.context.size * 100 } : {}),
    } };
  }
}
