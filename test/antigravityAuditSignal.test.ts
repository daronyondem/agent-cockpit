import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const mac = process.platform === 'darwin' ? test : test.skip;
mac.each([
  { signal: 'SIGKILL', args: [], receipt: 'audit-fixture:term:kill:wrong-version:stale-exec:unchanged-start:exit' },
  { signal: 'SIGSTOP', args: ['SIGSTOP'], receipt: 'checked\nchecked\naudit-fixture:stop:kill:wrong-version:stale-exec:unchanged-start:checked-start:checked-uids:exit' },
])('native public audit tokens protect $signal against stale exec/invalid version and changed start/UIDs', async ({ args, receipt }) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-audit-native-'));
  const exec = promisify(execFile), binary = path.join(root, 'fixture');
  try {
    await exec('/usr/bin/xcrun', ['clang', '-O2', '-Wall', '-Wextra', '-Werror', path.join(__dirname, 'fixtures/antigravityAuditSignal.c'), '-lbsm', '-o', binary], { timeout: 30000 });
    const result = await exec(binary, args, { timeout: 25000, maxBuffer: 65536 });
    expect(result.stdout.trim()).toBe(receipt);
    expect(result.stderr).toBe('');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
