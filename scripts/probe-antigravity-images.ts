import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { createCanvas } from '@napi-rs/canvas';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { startAntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';

export function imageProbeReply(value: string, nonce: string): void {
  assert.ok(value.includes(nonce), 'Native model did not read pixel nonce');
  assert.match(value.toLowerCase(), /red/); assert.match(value.toLowerCase(), /blue/);
  assert.match(value.toLowerCase(), /circle/); assert.match(value.toLowerCase(), /square/);
}
async function main(): Promise<void> {
  assert.equal(process.env.ANTIGRAVITY_IMAGE_PROBE, '1'); assert.equal(process.platform, 'darwin'); assert.equal(process.arch, 'arm64');
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-images-')); await fs.chmod(root, 0o700);
  const nonce = `PIXEL_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const canvas = createCanvas(900, 300), context = canvas.getContext('2d');
  context.fillStyle = 'white'; context.fillRect(0, 0, 900, 300); context.fillStyle = 'black'; context.font = 'bold 46px sans-serif';
  context.fillText(nonce, 30, 80); context.fillStyle = 'red'; context.beginPath(); context.arc(150, 190, 55, 0, 2 * Math.PI); context.fill();
  context.fillStyle = 'blue'; context.fillRect(450, 140, 110, 110);
  const bytes = canvas.toBuffer('image/png'); await fs.writeFile(path.join(root, 'synthetic.png'), bytes, { mode: 0o600 });
  let runtime: Awaited<ReturnType<typeof startAntigravityNativeRuntime>> | undefined, failure: unknown, cleanup = false;
  const frames: unknown[] = []; let model = '', text = '', count = 0, observedImage = false;
  const original = AntigravityAcpClient.prototype.request;
  const report = { scope: 'A40-PNG-primitive', passed: false, cliVersion: '1.5.9', model: '', prompts: 0, pixelNonceRead: false,
    colorsShapesRead: false, exactImageBytes: false, cleanupVerified: false, chatCertified: false, kbCertified: false, browserCertified: false };
  const timer = setTimeout(() => { void runtime?.close().catch(() => {}); }, 3 * 60_000);
  try {
    const candidate = await resolveAntigravityChatRuntime({ profile: { id: 'image-fixture', name: 'Synthetic image', harness: 'antigravity', authMode: 'account',
      command: process.env.ANTIGRAVITY_CHAT_COMMAND, createdAt: '', updatedAt: '' }, cwd: root, workspaceId: 'synthetic-image' });
    AntigravityAcpClient.prototype.request = function(method, params = {}, timeout, confirmed) {
      if (method === 'session/prompt') {
        assert.equal(++count, 1); const blocks = params.prompt as Array<Record<string, unknown>>;
        assert.equal(blocks.length, 2); assert.equal(blocks[1].type, 'image'); assert.equal(blocks[1].mimeType, 'image/png');
        assert.ok(Buffer.from(String(blocks[1].data), 'base64').equals(bytes)); observedImage = true;
      }
      return original.call(this, method, params, timeout, confirmed);
    };
    runtime = await startAntigravityNativeRuntime(candidate, new AbortController().signal, owner => { runtime = owner; });
    await runtime.prepare({}); model = await runtime.configure({ model: process.env.ANTIGRAVITY_IMAGE_MODEL || undefined, effort: 'high' });
    const current = runtime;
    const remove = current.activate(frame => {
      assert.ok(frames.length < 5000); frames.push(frame);
      assert.equal(frame.params?.sessionId, current.session!.sessionId); const update = frame.params?.update as Record<string, unknown>;
      assert.equal(frame.method, 'session/update');
      assert.ok(['agent_message_chunk', 'agent_thought_chunk', 'usage_update', 'config_option_update', 'available_commands_update', 'session_info_update', 'user_message_chunk'].includes(String(update.sessionUpdate)), 'Unexpected tool/decision');
      if (update.sessionUpdate === 'agent_message_chunk') { const content = update.content as { type: string; text: string }; assert.equal(content.type, 'text'); text += content.text; }
    });
    try {
      const reply = await current.client.request('session/prompt', { sessionId: current.session!.sessionId, prompt: [
        { type: 'text', text: 'Inspect only the attached image. Transcribe its identifier exactly and describe the two colored shapes from left to right. Do not call any tools or read files.' },
        { type: 'image', mimeType: 'image/png', data: bytes.toString('base64') },
      ] }, 120_000) as { stopReason: string };
      assert.equal(reply.stopReason, 'end_turn'); imageProbeReply(text, nonce);
      Object.assign(report, { passed: true, pixelNonceRead: true, colorsShapesRead: true, exactImageBytes: observedImage });
    } finally { remove(); }
  } catch (error) { failure = error; }
  finally {
    clearTimeout(timer); try { await runtime?.close(); cleanup = true; } catch (error) { failure ??= error; }
    AntigravityAcpClient.prototype.request = original;
    Object.assign(report, { model, prompts: count, cleanupVerified: cleanup, passed: report.passed && cleanup && !failure });
    if (failure) { await fs.writeFile(path.join(root, 'private-failure.log'), failure instanceof Error ? failure.stack || failure.message : 'Unknown', { mode: 0o600, flag: 'wx' });
      await fs.writeFile(path.join(root, 'private-frames.json'), JSON.stringify(frames), { mode: 0o600, flag: 'wx' }); }
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify(report, null, 2), { mode: 0o600, flag: 'wx' });
    process.stdout.write(`${report.passed ? 'PASS' : 'FAIL'} Antigravity image primitive: ${root}/compatibility-report.json\n`);
    if (!report.passed) process.exitCode = 1;
  }
}
if (require.main === module) void main().catch(() => { process.stderr.write('Image probe preflight failed.\n'); process.exitCode = 1; });
