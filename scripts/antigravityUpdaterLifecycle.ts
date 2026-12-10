import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import { constants } from 'fs';
import path from 'path';
import { setTimeout as delay } from 'timers/promises';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { AntigravityRpcError, antigravityRecord } from '../src/services/backends/antigravityProtocol';

/** Private bounded state receipt; hashes and paths are not published by the runner. */
export async function antigravityUpdaterState(root: string): Promise<string> {
  const entries: unknown[] = [];
  let bytes = 0;
  let exists = false;
  let rootMode: number | undefined;
  try {
    const stat = await fs.lstat(root); assert.ok(stat.isDirectory() || stat.isFile(), 'Updater root is unsupported'); exists = true; rootMode = stat.mode;
    if (stat.isFile()) {
      assert.ok(stat.size <= 4 * 1024 * 1024, 'Updater state exceeds byte limit');
      const handle = await fs.open(root, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const content = Buffer.alloc(stat.size);
        assert.equal((await handle.read(content, 0, content.length, 0)).bytesRead, content.length);
        const after = await handle.stat();
        assert.ok(after.isFile() && after.size === stat.size && after.mtimeMs === stat.mtimeMs
          && after.ctimeMs === stat.ctimeMs && after.ino === stat.ino, 'Updater file changed during observation');
        return crypto.createHash('sha256').update(JSON.stringify({ mode: after.mode, modified: after.mtimeMs,
          hash: crypto.createHash('sha256').update(content).digest('hex') })).digest('hex');
      } finally { await handle.close(); }
    }
  }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const walk = async (directory: string, depth: number): Promise<void> => {
    assert.ok(depth <= 8, 'Updater state exceeds depth limit');
    let children;
    try { children = await fs.readdir(directory, { withFileTypes: true }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT' && depth === 0) return; throw error; }
    for (const entry of children.sort((left, right) => left.name.localeCompare(right.name))) {
      assert.ok(entries.length < 1000, 'Updater state exceeds entry limit');
      const file = path.join(directory, entry.name), stat = await fs.lstat(file);
      assert.ok(!stat.isSymbolicLink() && (stat.isFile() || stat.isDirectory()), 'Updater state contains unsupported entry');
      const metadata = { path: path.relative(root, file), mode: stat.mode, size: stat.size, modified: stat.mtimeMs };
      if (stat.isDirectory()) { entries.push(metadata); await walk(file, depth + 1); }
      else {
        bytes += stat.size; assert.ok(bytes <= 4 * 1024 * 1024, 'Updater state exceeds byte limit');
        const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const content = Buffer.alloc(stat.size);
          const read = await handle.read(content, 0, content.length, 0);
          assert.equal(read.bytesRead, content.length, 'Updater file read incomplete');
          const after = await handle.stat();
          assert.ok(after.isFile() && after.size === stat.size && after.mtimeMs === stat.mtimeMs && after.ino === stat.ino
            && after.mode === stat.mode && after.ctimeMs === stat.ctimeMs, 'Updater file changed during observation');
          entries.push({ ...metadata, hash: crypto.createHash('sha256').update(content).digest('hex') });
        } finally { await handle.close(); }
      }
    }
  };
  await walk(root, 0);
  return crypto.createHash('sha256').update(JSON.stringify({ exists, rootMode, entries })).digest('hex');
}

/** Normal ACP path, no test mode, prompt, authenticate, update or tools. */
export async function inspectAntigravityUpdaterLifecycle(client: AntigravityAcpClient, cwd: string,
  unchanged: () => Promise<void>, wait: () => Promise<void> = () => delay(10000)) {
  const remove = client.subscribe(() => { throw new Error('Unexpected updater lifecycle activity'); });
  try {
    const init = antigravityRecord(await client.request('initialize', { protocolVersion: 1,
      clientInfo: { name: 'agent-cockpit-updater-lifecycle', version: '1' },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, 20000));
    assert.equal(init.protocolVersion, 1); assert.equal(antigravityRecord(init.agentInfo).version, '1.5.9');
    await unchanged();
    let checks = 0;
    for (let index = 0; index < 6; index++) {
      await wait(); assert.equal(client.isClosed, false, 'Updater lifecycle retired during idle');
      let missing = false;
      try { await client.request('session/list', { cwd }, 20000); }
      catch (error) { missing = error instanceof AntigravityRpcError && error.code === -32000 && error.message === 'Authentication required'; }
      assert.equal(missing, true, 'Anonymous idle check did not confirm missing auth');
      assert.equal(client.isClosed, false); await unchanged(); checks++;
    }
    // Caller retains its lifetime guard through final EOF/drain.
    return { idleWindows: 6, anonymousChecks: checks, checkpoints: checks + 1, normalAcpVerified: true };
  } finally { remove(); }
}
