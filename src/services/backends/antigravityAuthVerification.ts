import crypto from 'crypto';
import type { AntigravityAcpClient } from './antigravityProtocol';
import { antigravityRecord } from './antigravityProtocol';
import { antigravityReadinessError } from './antigravityErrors';
import { AntigravityReadinessError } from './antigravityReadinessError';

const VERIFICATION_UPDATES = new Set(['available_commands_update', 'config_option_update', 'usage_update', 'session_info_update',
  'user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk']);

/** Keep this guard through session close/EOF, beyond a completed nonce turn. */
export function guardAntigravityVerification(client: AntigravityAcpClient, sessionId: () => string | undefined): () => void {
  return client.subscribe((message, reply) => {
    const update = antigravityRecord(message.params?.update);
    if (reply || message.method !== 'session/update' || message.params?.sessionId !== sessionId()
      || !VERIFICATION_UPDATES.has(String(update.sessionUpdate))) {
      throw new Error('Unexpected native verification activity');
    }
  });
}

/** One fresh synthetic inference, no replay. Not a strict zero-tool capability. */
export async function verifyAntigravityInference(client: AntigravityAcpClient, sessionId: string): Promise<{
  exactResponse: true; stopReason: 'end_turn'; toolEvents: 0; decisions: 0;
}> {
  const nonce = `AGY_AUTH_${crypto.randomBytes(12).toString('hex')}`;
  let text = ''; let unexpected = false;
  const unsubscribe = client.subscribe((message, reply) => {
    if (reply) { unexpected = true; throw new Error('Unexpected authentication-check interaction'); }
    if (message.method !== 'session/update') { unexpected = true; throw new Error('Unexpected authentication-check activity'); }
    if (message.params?.sessionId !== sessionId) { unexpected = true; throw new Error('Authentication-check session mismatch'); }
    const update = antigravityRecord(message.params?.update);
    if (!VERIFICATION_UPDATES.has(String(update.sessionUpdate))) {
      unexpected = true; throw new Error('Unexpected authentication-check activity');
    }
    if (update.sessionUpdate === 'agent_message_chunk') {
      const content = antigravityRecord(update.content);
      if (content.type !== 'text' || typeof content.text !== 'string' || Buffer.byteLength(text) + Buffer.byteLength(content.text) > 4096) {
        unexpected = true; throw new Error('Invalid authentication-check text');
      }
      text += content.text;
    }
  });
  try {
    const result = antigravityRecord(await client.request('session/prompt', { sessionId,
      prompt: [{ type: 'text', text: `Reply with exactly ${nonce} and nothing else. Do not call any tools, read files, run commands, or access URLs.` }] }, 120_000));
    if (unexpected || client.isClosed || text.trim() !== nonce || result.stopReason !== 'end_turn') {
      throw new AntigravityReadinessError('verification-failed', 'Antigravity fresh authentication inference failed');
    }
    return { exactResponse: true, stopReason: 'end_turn', toolEvents: 0, decisions: 0 };
  } catch (error) {
    try { await client.close(); }
    catch { throw new Error('Antigravity authentication-check cleanup failed'); }
    throw antigravityReadinessError(error, 'Antigravity fresh authentication inference failed');
  } finally { unsubscribe(); }
}
