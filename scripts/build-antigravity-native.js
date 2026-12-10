#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { BINARY, SOURCE, digest, inspectBundle } = require('./antigravity-native-bundle');

/** Release-build step only. Never compile during installation or application startup. */
function buildAntigravityNative({ root, outDir }) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Native helper build requires macOS arm64');
  if (!path.isAbsolute(root) || !path.isAbsolute(outDir) || fs.existsSync(outDir)) throw new Error('Build requires a new absolute output directory');
  fs.mkdirSync(outDir, { mode: 0o700 });
  try {
    const sourceSha256 = digest(fs.readFileSync(path.join(root, SOURCE)));
    fs.mkdirSync(path.join(outDir, 'darwin-arm64'));
    const binary = path.join(outDir, BINARY);
    execFileSync('/usr/bin/xcrun', ['clang', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror',
      '-mmacosx-version-min=13.0', path.join(root, SOURCE), '-lbsm', '-o', binary], { timeout: 30000, maxBuffer: 1048576, stdio: 'pipe' });
    fs.chmodSync(binary, 0o755);
    const bytes = fs.readFileSync(binary);
    if (digest(fs.readFileSync(path.join(root, SOURCE))) !== sourceSha256) throw new Error('Source changed during compilation');
    const manifest = { schemaVersion: 1, platform: 'darwin', arch: 'arm64', protocolVersion: 1, path: BINARY,
      source: SOURCE, sourceSha256, sha256: digest(bytes), size: bytes.length };
    fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
    return inspectBundle(outDir, root);
  } catch {
    fs.rmSync(outDir, { recursive: true, force: true });
    throw new Error('Antigravity native helper build failed');
  }
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 2 || args[0] !== '--out-dir') throw new Error('Use --out-dir <new absolute directory>');
    const manifest = buildAntigravityNative({ root: path.resolve(__dirname, '..'), outDir: args[1] });
    process.stdout.write(JSON.stringify(manifest, null, 2) + '\n');
  } catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
}

module.exports = { buildAntigravityNative };
