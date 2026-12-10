import assert from 'assert/strict';
import crypto from 'crypto';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityRecord } from '../src/services/backends/antigravityProtocol';
import { AntigravityEventDecoder } from '../src/services/backends/antigravityEvents';
import { antigravityUsageCounters } from '../src/services/backends/antigravityUsage';
import { validateAntigravitySessionConfig } from '../src/services/backends/antigravityContinuity';
import type { AntigravityConfigOption } from '../src/types';

const METADATA = new Set(['usage_update', 'config_option_update', 'available_commands_update', 'session_info_update']);

/** Synthetic conversation only. The second prompt must not contain the nonce. */
export async function probeAntigravityContinuityTurn(client: AntigravityAcpClient, sessionId: string,
  prompt: string, expected?: string, config?: readonly AntigravityConfigOption[]) {
  const generation = Symbol(), decoder = new AntigravityEventDecoder(sessionId, generation, crypto.randomUUID(), { version: '1.5.9' });
  let complete = false; let frames = 0; let textBytes = 0;
  const terminal: { events: ReturnType<AntigravityEventDecoder['finish']> } = { events: [] };
  const remove = client.subscribe((message, reply) => {
    if (++frames > 1000 || reply || message.method !== 'session/update' || message.params?.sessionId !== sessionId) {
      throw new Error('Unexpected continuity probe activity');
    }
    const update = antigravityRecord(message.params.update);
    if (update.sessionUpdate === 'config_option_update') validateAntigravitySessionConfig(update.configOptions, config);
    if (complete) {
      if (!METADATA.has(String(update.sessionUpdate))) throw new Error('Late continuity turn activity');
      return;
    }
    if (!METADATA.has(String(update.sessionUpdate))
      && !['user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk'].includes(String(update.sessionUpdate))) {
      throw new Error('Unexpected continuity tool or interaction');
    }
    const content = antigravityRecord(update.content);
    if (['user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk'].includes(String(update.sessionUpdate))) {
      if (content.type !== 'text' || typeof content.text !== 'string') throw new Error('Invalid continuity text');
      textBytes += Buffer.byteLength(content.text);
      if (textBytes > 64 * 1024) throw new Error('Continuity text limit exceeded');
    }
    decoder.decode(message, generation);
  });
  try {
    const seal = (value: unknown) => { complete = true; terminal.events = decoder.finish(value, generation); };
    const result = await client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] }, 120_000, seal);
    if (!complete) seal(result);
    assert.equal(client.isClosed, false);
    const answer = terminal.events.find(event => event.type === 'result');
    assert.ok(answer && answer.type === 'result');
    assert.ok(expected === undefined ? answer.content.trim().length >= 100 : answer.content.trim() === expected,
      'Synthetic continuity answer mismatch');
    const usage = antigravityUsageCounters(antigravityRecord(result).usage);
    assert.ok(usage, 'Continuity usage contract unavailable');
    const contribution = terminal.events.find(event => event.type === 'usage');
    assert.ok(contribution && contribution.type === 'usage');
    assert.equal(contribution.usage.inputTokens + contribution.usage.outputTokens
      + contribution.usage.cacheReadTokens + contribution.usage.cacheWriteTokens, usage.totalTokens);
    // Leave late-activity validation active until the caller drains the process.
    return { counters: usage, exactRecallVerified: expected !== undefined, productionDecoderVerified: true };
  } catch (error) { remove(); throw error; }
}

export function antigravityContinuityPrompts() {
  const nonce = `AGY_CONTINUITY_${crypto.randomBytes(12).toString('hex')}`;
  return {
    nonce,
    seed: `Remember this synthetic continuity code for the next prompt: ${nonce}. For this reply write one fictional 200-word paragraph about a blue square. Do not include the code in this reply. Do not call tools, read files, run commands or access URLs.`,
    recall: 'Reply with exactly the synthetic continuity code from my previous message and nothing else. Do not call tools, read files, run commands or access URLs.',
  };
}
