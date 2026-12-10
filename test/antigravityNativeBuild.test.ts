import fs from 'fs';
import os from 'os';
import path from 'path';

test('failed compiler removes only new output and preserves pre-existing parent files', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!, arch = Object.getOwnPropertyDescriptor(process, 'arch')!;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-build-fault-'));
  fs.mkdirSync(path.join(root, 'scripts')); fs.writeFileSync(path.join(root, 'scripts/antigravity-process-inspector.c'), 'source');
  fs.writeFileSync(path.join(root, 'preserve'), 'unchanged');
  const execute = jest.fn(() => { throw new Error('private compiler details'); });
  try {
    Object.defineProperty(process, 'platform', { value: 'darwin' }); Object.defineProperty(process, 'arch', { value: 'arm64' });
    jest.isolateModules(() => {
      jest.doMock('child_process', () => ({ execFileSync: execute }));
      const { buildAntigravityNative } = require('../scripts/build-antigravity-native');
      expect(() => buildAntigravityNative({ root, outDir: path.join(root, 'new') })).toThrow('native helper build failed');
    });
    expect(execute).toHaveBeenCalledTimes(1); expect(fs.existsSync(path.join(root, 'new'))).toBe(false);
    expect(fs.readFileSync(path.join(root, 'preserve'), 'utf8')).toBe('unchanged');
  } finally {
    Object.defineProperty(process, 'platform', platform); Object.defineProperty(process, 'arch', arch);
    jest.dontMock('child_process'); jest.resetModules(); fs.rmSync(root, { recursive: true, force: true });
  }
});
