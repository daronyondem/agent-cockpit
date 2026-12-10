import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { setTimeout as delay } from 'timers/promises';
import { once } from 'events';
import { resolveAntigravityRuntime } from '../src/services/backends/antigravityRuntime';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV, parseAntigravityProcessTable } from '../src/services/backends/antigravityProcess';
import { awaitProbeExit } from '../scripts/antigravityProbe';
import type { AntigravityProcessIdentity } from '../src/types';

const mac = process.platform === 'darwin' ? describe : describe.skip;
mac('escaped-descendant limits are not containment certification', () => {
  let root: string, fixture: string, helper: string;
  const exec = promisify(execFile);
  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-escape-'));
    fixture = path.join(root, 'escape'); helper = path.join(root, 'inspector');
    for (const [source, output] of [['test/fixtures/antigravityEscape.c', fixture], ['scripts/antigravity-process-inspector.c', helper]]) {
      await exec('/usr/bin/xcrun', ['clang', '-O2', '-Wall', '-Wextra', '-Werror', path.join(process.cwd(), source), '-lbsm', '-o', output], { timeout: 30000 });
    }
  });
  afterAll(async () => { if (root) await fs.rm(root, { recursive: true, force: true }); });
  test.each(['marked', 'markerless', 'capture-failure'])('%s orphan after root-only observation is never adopted by group or marker', async kind => {
    const candidate = await resolveAntigravityRuntime({ profile: { id: 'fixture', name: 'Fixture', harness: 'antigravity', authMode: 'account', command: helper, createdAt: '', updatedAt: '' }, cwd: root, workspaceId: 'fixture' });
    const inspector = antigravityMacInspector(candidate.executable), token = crypto.randomUUID();
    const child = spawn(fixture, [kind === 'capture-failure' ? 'markerless' : kind], { detached: true, env: { PATH: '/usr/bin:/bin', [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token }, stdio: ['pipe', 'pipe', 'ignore'] });
    // Worker inherits stdout; close cannot complete until that bounded worker exits.
    const closed = once(child, 'close'); void closed.catch(() => {});
    let output = '', orphan: AntigravityProcessIdentity | undefined;
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    const deadline = Date.now() + 5000;
    // Capture the root, then hold further snapshots across fork/reparent/exec.
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let first = true;
    const scope = new AntigravityProcessScope(child, token, { signal: inspector.signal, snapshot: async pids => {
      if (first) first = false;
      else await gate;
      return inspector.snapshot(pids);
    } });
    try {
      while (!output.includes('ready\n')) { expect(Date.now()).toBeLessThan(deadline); await delay(10); }
      scope.watch(); while (!scope.hasObserved(child.pid!)) { expect(Date.now()).toBeLessThan(deadline); await delay(10); }
      child.stdin.write('G'); await awaitProbeExit(child);
      while (!/worker:\d+\n/.test(output)) { expect(Date.now()).toBeLessThan(deadline); await delay(10); }
      const id = Number(output.match(/orphan:(\d+)/)?.[1]); expect(id).toBeGreaterThan(1);
      expect(Number(output.match(/worker:(\d+)/)?.[1])).toBe(id);
      if (kind === 'capture-failure') {
        // Failed metadata cannot authorize a numeric-PID kill. Finally must await worker self-exit/pipe close.
        const capture = async () => { throw new Error('fixture metadata denial'); };
        await expect(capture()).rejects.toThrow('metadata denial');
        return;
      }
      orphan = (await inspector.snapshot([id])).find(item => item.pid === id); expect(orphan).toBeDefined();
      expect(orphan!.parent).not.toBe(child.pid); expect(orphan!.group).toBe(id);
      const metadata = await exec('/bin/ps', ['eww', '-U', String(process.getuid!()), '-o', 'pid=,ppid=,pgid=,uid=,stat=,lstart=,command='], {
        timeout: 750, maxBuffer: 32 * 1024 * 1024, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', TZ: 'UTC' },
      });
      const markerVisible = parseAntigravityProcessTable(metadata.stdout, process.getuid!(), token).find(item => item.pid === id)?.marked === true;
      expect(markerVisible).toBe(kind === 'marked');
      release();
      if (kind === 'marked') await expect(scope.stop()).rejects.toThrow('could not verify ownership');
      else await scope.stop(); // A known limit: success of observed drain is not proof of zero escaped children.
      const survivor = (await inspector.snapshot([id])).find(item => item.pid === id);
      expect(survivor?.startMicros).toBe(orphan!.startMicros); expect(survivor?.zombie).toBe(false);
      expect(scope.hasObserved(id)).toBe(false);
    } finally {
      release(); child.stdin.end(); await scope.stop().catch(() => {});
      // Explicit fixture supervisor, not scope ownership, authorizes this identity-checked cleanup.
      if (orphan) await inspector.signal(orphan, 'SIGKILL').catch(() => {});
      await awaitProbeExit(child, 20000);
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([closed, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Escaped fixture output drain unverified')), 20000); })]);
      } finally { clearTimeout(timer); }
      if (orphan) {
        while ((await inspector.snapshot([orphan.pid])).some(item => item.startMicros === orphan!.startMicros && !item.zombie)) {
          expect(Date.now()).toBeLessThan(deadline + 5000); await delay(20);
        }
      }
    }
  });
});
