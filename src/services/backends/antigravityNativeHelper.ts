import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { AntigravityExecutablePin } from '../../types';
import { antigravityRecord } from './antigravityProtocol';
import { resolveAntigravityRuntime } from './antigravityRuntime';
import { AntigravityReadinessError } from './antigravityReadinessError';

/** Passive release-local admission; no PATH/env override, compiler or helper execution. */
export async function resolveAntigravityNativeHelper(appRoot: string): Promise<AntigravityExecutablePin> {
  if (process.platform !== 'darwin' || process.arch !== 'arm64' || !path.isAbsolute(appRoot)) {
    throw new AntigravityReadinessError('helper-unavailable', 'Antigravity packaged process helper is unavailable');
  }
  try {
    const root = await fs.realpath(appRoot);
    const directory = path.join(root, 'native'), architecture = path.join(directory, 'darwin-arm64');
    if (!(await fs.lstat(directory)).isDirectory() || !(await fs.lstat(architecture)).isDirectory()) throw new Error('Invalid directory');
    const manifestPath = path.join(directory, 'manifest.json');
    if (!(await fs.lstat(manifestPath)).isFile()) throw new Error('Invalid manifest');
    const file = await fs.open(manifestPath, 'r');
    let manifest: Record<string, unknown>;
    try {
      const size = (await file.stat()).size;
      if (size > 16384) throw new Error('Invalid manifest');
      const bytes = Buffer.alloc(size);
      if ((await file.read(bytes, 0, size, 0)).bytesRead !== size) throw new Error('Short manifest');
      manifest = antigravityRecord(JSON.parse(bytes.toString('utf8')));
    } finally { await file.close(); }
    if (manifest.schemaVersion !== 1 || manifest.platform !== 'darwin' || manifest.arch !== 'arm64'
      || manifest.protocolVersion !== 1 || manifest.path !== 'darwin-arm64/antigravity-process-inspector'
      || manifest.source !== 'scripts/antigravity-process-inspector.c'
      || typeof manifest.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.sha256)
      || typeof manifest.sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.sourceSha256)
      || !Number.isSafeInteger(manifest.size) || Number(manifest.size) < 64 || Number(manifest.size) > 1048576) throw new Error('Invalid manifest');
    const source = path.join(root, 'scripts/antigravity-process-inspector.c');
    if (!(await fs.lstat(path.join(root, 'scripts'))).isDirectory()
      || !(await fs.lstat(source)).isFile() || (await fs.stat(source)).size > 262144
      || crypto.createHash('sha256').update(await fs.readFile(source)).digest('hex') !== manifest.sourceSha256) throw new Error('Invalid source');
    const command = path.join(architecture, 'antigravity-process-inspector');
    const stat = await fs.lstat(command);
    if (!stat.isFile() || stat.size !== manifest.size || stat.mode & 0o022) throw new Error('Invalid helper');
    const candidate = await resolveAntigravityRuntime({ profile: { id: 'packaged-process-helper', name: 'Packaged process helper',
      harness: 'antigravity', authMode: 'account', command, createdAt: '', updatedAt: '' },
    cwd: root, workspaceId: 'packaged-process-helper', baseEnv: {} });
    if (candidate.executable.path !== command || candidate.executable.sha256 !== manifest.sha256) throw new Error('Invalid helper pin');
    return candidate.executable;
  } catch { throw new AntigravityReadinessError('helper-unavailable', 'Antigravity packaged process helper is unavailable'); }
}
