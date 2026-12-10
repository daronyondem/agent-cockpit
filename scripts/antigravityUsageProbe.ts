import assert from 'assert/strict';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityRecord } from '../src/services/backends/antigravityProtocol';
import { antigravityUsageCounters, AntigravityTurnUsage } from '../src/services/backends/antigravityUsage';

const FIELDS = ['inputTokens', 'outputTokens', 'cachedReadTokens', 'cachedWriteTokens', 'thoughtTokens', 'totalTokens'] as const;

export function validateAntigravityProbeScopes(env: NodeJS.ProcessEnv): void {
  assert.ok(['ANTIGRAVITY_EVENT_PROBE', 'ANTIGRAVITY_USAGE_PROBE', 'ANTIGRAVITY_PERMISSION_PROBE', 'ANTIGRAVITY_QUESTION_PROBE', 'ANTIGRAVITY_CONTAINMENT_PROBE', 'ANTIGRAVITY_CONTINUITY_PROBE', 'ANTIGRAVITY_MCP_PROBE', 'ANTIGRAVITY_INSTRUCTIONS_PROBE'].filter(key => env[key] === '1').length <= 1,
    'Event, usage and permission probes require separate native scopes');
}

/** Synthetic ACP-only evidence; headless counters have a separate contract. */
export async function probeAntigravityUsage(client: AntigravityAcpClient, sessionId: string, observe: (value: unknown) => void = () => {}) {
  const turns: Array<{ counters: Record<string, number>; context: { used: number; size: number } | null }> = [];
  const contributions: Array<{ total: number; contextPercentage?: number }> = [];
  let retainedObserver: (() => void) | undefined;
  for (const prompt of ['Write one fictional 200-word paragraph about a blue square. Do not call tools, read files, or access URLs.',
    'Reply exactly OK and nothing else. Do not call tools.']) {
    retainedObserver?.();
    let text = '';
    let textBytes = 0; let frameCount = 0;
    let context: { used: number; size: number } | null = null;
    const generation = Symbol(), accounting = new AntigravityTurnUsage(generation, '1.5.9');
    let completed = false;
    const terminal: { contribution: ReturnType<AntigravityTurnUsage['complete']> } = { contribution: null };
    const unsubscribe = client.subscribe(message => {
      if (++frameCount > 1000) throw new Error('Usage probe frame limit exceeded');
      if (message.method !== 'session/update' || message.params?.sessionId !== sessionId) throw new Error('Unexpected native usage activity');
      const update = antigravityRecord(message.params.update), content = antigravityRecord(update.content);
      if (completed) {
        if (!['usage_update', 'config_option_update', 'available_commands_update', 'session_info_update'].includes(String(update.sessionUpdate))) {
          throw new Error('Native usage emitted late turn activity');
        }
        return;
      }
      if (!['usage_update', 'config_option_update', 'available_commands_update', 'session_info_update', 'user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk'].includes(String(update.sessionUpdate))) {
        throw new Error('Unexpected native usage activity');
      }
      if (update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'agent_thought_chunk') {
        if (content.type !== 'text' || typeof content.text !== 'string') throw new Error('Usage probe text is invalid');
        textBytes += Buffer.byteLength(content.text);
        if (textBytes > 64 * 1024) throw new Error('Usage probe text exceeded limits');
        if (update.sessionUpdate === 'agent_message_chunk') text += content.text;
      }
      if (update.sessionUpdate === 'usage_update') {
        context = Number.isSafeInteger(update.used) && Number.isSafeInteger(update.size) && (update.used as number) >= 0
          && (update.size as number) > 0 && (update.used as number) <= (update.size as number)
          ? { used: update.used as number, size: update.size as number } : null;
        accounting.snapshot(update, generation);
      }
    });
    try {
      const seal = (value: unknown) => { completed = true; terminal.contribution = accounting.complete(value, generation); };
      const result = antigravityRecord(await client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] }, 120_000, seal));
      if (!completed) seal(result);
      assert.equal(result.stopReason, 'end_turn'); assert.equal(client.isClosed, false);
      const answerVerified = !turns.length ? text.trim().length >= 100 : text.trim() === 'OK';
      const native = antigravityRecord(result.usage);
      const counters: Record<string, number> = {};
      for (const field of FIELDS) if (Number.isSafeInteger(native[field]) && (native[field] as number) >= 0) counters[field] = native[field] as number;
      observe({ turns: [...turns, { counters, context }], lastAnswerVerified: answerVerified });
      for (const field of FIELDS) {
        assert.ok(Number.isSafeInteger(native[field]) && (native[field] as number) >= 0, 'Native usage field missing or invalid');
      }
      turns.push({ counters, context });
      assert.ok(answerVerified, `Synthetic usage turn ${turns.length} answer mismatch`);
      assert.ok(antigravityUsageCounters(native), 'Native usage overlap equation was not verified');
      const event = terminal.contribution;
      assert.ok(event, 'Production usage contribution was unavailable');
      const total = event.usage.inputTokens + event.usage.outputTokens + event.usage.cacheReadTokens + event.usage.cacheWriteTokens;
      assert.equal(total, counters.totalTokens); assert.equal(accounting.complete(result, generation), null);
      contributions.push({ total, contextPercentage: event.usage.contextUsagePercentage });
      retainedObserver = unsubscribe;
    } catch (error) { unsubscribe(); throw error; }
  }
  assert.ok(turns[1].counters.outputTokens < turns[0].counters.outputTokens, 'Probe cannot distinguish cumulative output counters');
  return { turns, contributions, contributionVerified: true, acpOutputIsTurnLocal: true, headlessVerified: false, resumedSessionVerified: false };
}
