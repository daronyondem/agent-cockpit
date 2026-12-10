import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityUpdaterState, inspectAntigravityUpdaterLifecycle } from '../scripts/antigravityUpdaterLifecycle';

test('bounded updater receipt detects create/content/remove and rejects symlinks', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-state-test-')), target = path.join(root, 'updater');
  try {
    const absent = await antigravityUpdaterState(target); await fs.mkdir(target);
    const empty = await antigravityUpdaterState(target); expect(empty).not.toBe(absent);
    if (process.platform !== 'win32') {
      const mode = (await fs.stat(target)).mode & 0o777;
      await fs.chmod(target, mode === 0o700 ? 0o755 : 0o700); expect(await antigravityUpdaterState(target)).not.toBe(empty); await fs.chmod(target, mode);
    }
    await fs.writeFile(path.join(target, 'state.json'), 'synthetic');
    const created = await antigravityUpdaterState(target); expect(created).not.toBe(empty);
    expect(await antigravityUpdaterState(target)).toBe(created);
    await fs.writeFile(path.join(target, 'state.json'), 'changed'); expect(await antigravityUpdaterState(target)).not.toBe(created);
    await fs.rm(path.join(target, 'state.json')); expect(await antigravityUpdaterState(target)).toBe(empty);
    await fs.symlink(root, path.join(target, 'link')); await expect(antigravityUpdaterState(target)).rejects.toThrow('unsupported');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('oversized updater data rejects rather than creating an empty unchanged receipt', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-state-test-'));
  try { await fs.writeFile(path.join(root, 'huge'), Buffer.alloc(4 * 1024 * 1024 + 1)); await expect(antigravityUpdaterState(root)).rejects.toThrow('byte limit'); }
  finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('standalone last-check timestamp receipt distinguishes absence, creation and content change', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-state-test-')), file = path.join(root, 'last_check.timestamp');
  try {
    const absent = await antigravityUpdaterState(file); await fs.writeFile(file, 'synthetic');
    const created = await antigravityUpdaterState(file); expect(created).not.toBe(absent);
    expect(await antigravityUpdaterState(file)).toBe(created);
    await fs.writeFile(file, 'changed'); expect(await antigravityUpdaterState(file)).not.toBe(created);
    const linked = path.join(root, 'link'); await fs.symlink(file, linked);
    await expect(antigravityUpdaterState(linked)).rejects.toThrow('unsupported');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

function fixture(kind = 'success') {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {}), methods: string[] = [];
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()); methods.push(request.method);
    queueMicrotask(() => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id,
      ...(request.method === 'initialize' ? { result: { protocolVersion: 1, agentInfo: { version: kind === 'version' ? '1.5.10' : '1.5.9' } } }
        : kind === 'unexpected-success' ? { result: { sessions: [] } } : { error: { code: kind === 'wrong-code' ? -32603 : -32000, message: 'Authentication required' } }),
    }) + '\n'));
  });
  const unchanged = jest.fn(async () => { if (kind === 'mutation') throw new Error('Updater state changed'); });
  const wait = jest.fn(async () => {
    if (kind === 'closed') await client.close();
    if (kind === 'tool') child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'tool_call' } } }) + '\n');
  });
  return { client, methods, unchanged, wait };
}

test('normal ACP lifecycle checks six windows without prompts/authenticate/update/test-mode requests', async () => {
  const value = fixture();
  try {
    expect(await inspectAntigravityUpdaterLifecycle(value.client, '/synthetic', value.unchanged, value.wait)).toEqual({ idleWindows: 6, anonymousChecks: 6, checkpoints: 7, normalAcpVerified: true });
    expect(value.methods).toEqual(['initialize', ...Array(6).fill('session/list')]); expect(value.unchanged).toHaveBeenCalledTimes(7);
    expect(value.wait).toHaveBeenCalledTimes(6);
  } finally { await value.client.close(); }
});

test.each(['version', 'unexpected-success', 'wrong-code', 'mutation', 'closed', 'tool'])('inconclusive lifecycle never passes (%s)', async kind => {
  const value = fixture(kind);
  try { await expect(inspectAntigravityUpdaterLifecycle(value.client, '/synthetic', value.unchanged, value.wait)).rejects.toThrow(); expect(value.methods.length).toBeLessThanOrEqual(2); }
  finally { await value.client.close(); }
});
