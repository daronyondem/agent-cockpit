import { execFile } from 'child_process';
import { promisify } from 'util';
import type { AntigravityProcessIdentity, AntigravityProcessInspector, AntigravityExecutablePin } from '../../types';
import { verifyAntigravityExecutable } from './antigravityRuntime';

const exec = promisify(execFile);

export function parseAntigravityMacProcesses(text: string): AntigravityProcessIdentity[] {
  if (Buffer.byteLength(text) > 8 * 1024 * 1024) throw new Error('Antigravity native snapshot exceeds limits');
  const seen = new Set<number>();
  return text.split('\n').filter(line => line.trim()).map(line => {
    let row: Record<string, unknown>;
    try { row = JSON.parse(line); } catch { throw new Error('Antigravity native snapshot is invalid'); }
    if (!row || typeof row !== 'object' || Array.isArray(row)
      || !['pid', 'parent', 'group', 'uid', 'realUid'].every(key => typeof row[key] === 'number' && Number.isSafeInteger(row[key]) && row[key] >= 0)
      || (row.pid as number) <= 1 || (row.pid as number) > 2147483647 || (row.parent as number) > 2147483647 || (row.group as number) < 1 || (row.group as number) > 2147483647
      || (row.uid as number) > 4294967295 || (row.realUid as number) > 4294967295 || seen.has(row.pid as number)
      || typeof row.startMicros !== 'string' || !/^[1-9][0-9]{0,19}$/.test(row.startMicros) || BigInt(row.startMicros) > 18446744073709551615n
      || typeof row.zombie !== 'boolean' || row.stopped !== undefined && typeof row.stopped !== 'boolean') throw new Error('Antigravity native snapshot is invalid');
    seen.add(row.pid as number);
    return { pid: row.pid as number, parent: row.parent as number, group: row.group as number, uid: row.uid as number,
      realUid: row.realUid as number, startMicros: row.startMicros, started: row.startMicros, zombie: row.zombie,
      ...(row.stopped !== undefined ? { stopped: row.stopped } : {}), marked: false };
  });
}

/** Caller explicitly pins a prebuilt helper; no runtime compilation or fallback. */
export function antigravityMacInspector(executable: AntigravityExecutablePin): AntigravityProcessInspector {
  if (process.platform !== 'darwin') throw new Error('Antigravity native inspector requires macOS');
  const run = async (args: string[]) => {
    await verifyAntigravityExecutable(executable);
    try {
      const { stdout } = await exec(executable.path, args, { timeout: 750, maxBuffer: 8 * 1024 * 1024,
        env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
      return stdout;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      const stderr = (error as { stderr?: unknown }).stderr;
      const detail = typeof stderr === 'string' ? stderr.trim().match(/^metadata-read-failed:(\d+):(\d+)(?:\nmetadata-denial:(tracked|untracked):(zombie|live|unavailable))?$/) : null;
      if (detail) throw new Error(`Antigravity native metadata read failed (${detail[1]},${detail[2]})${detail[3] ? ` ${detail[3]}-${detail[4]}` : ''}`);
      throw new Error(typeof code === 'number' && [2, 3, 4, 5].includes(code)
        ? `Antigravity native ${args[0] === 'signal' ? 'signal' : 'snapshot'} failed (${code})` : 'Antigravity native process inspection failed');
    }
  };
  return {
    snapshot: async tracked => {
      if (tracked.length > 65536 || tracked.some(pid => !Number.isSafeInteger(pid) || pid <= 1 || pid > 2147483647)) throw new Error('Antigravity tracked process identity is invalid');
      return parseAntigravityMacProcesses(await run(['snapshot', ...tracked.map(String)]));
    },
    signal: async (identity, signal) => {
      if (!identity.startMicros || !/^[1-9][0-9]{0,19}$/.test(identity.startMicros) || identity.realUid === undefined
        || BigInt(identity.startMicros) > 18446744073709551615n
        || !Number.isSafeInteger(identity.pid) || identity.pid <= 1 || identity.pid > 2147483647
        || ![identity.uid, identity.realUid].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 4294967295)
        || !['SIGSTOP', 'SIGTERM', 'SIGKILL'].includes(signal)) throw new Error('Antigravity native signal identity is invalid');
      const output = (await run(['signal', String(identity.pid), identity.startMicros, String(identity.uid), String(identity.realUid), signal])).trim();
      if (!['checked', 'gone'].includes(output)) throw new Error('Antigravity native signal outcome is invalid');
    },
  };
}
