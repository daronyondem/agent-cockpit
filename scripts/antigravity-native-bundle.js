const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const BINARY = 'darwin-arm64/antigravity-process-inspector';
const SOURCE = 'scripts/antigravity-process-inspector.c';
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** Build/package input only, never a user-configurable executable search path. */
function inspectBundle(root, sourceRoot) {
  if (!fs.lstatSync(root).isDirectory()) throw new Error('Invalid native helper directory');
  const manifestPath = path.join(root, 'manifest.json');
  const manifestStat = fs.lstatSync(manifestPath);
  if (!manifestStat.isFile() || manifestStat.size > 16384) throw new Error('Invalid native helper manifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest || manifest.schemaVersion !== 1 || manifest.platform !== 'darwin' || manifest.arch !== 'arm64'
    || manifest.protocolVersion !== 1 || manifest.path !== BINARY || manifest.source !== SOURCE
    || !/^[a-f0-9]{64}$/.test(manifest.sha256) || !/^[a-f0-9]{64}$/.test(manifest.sourceSha256)
    || !Number.isSafeInteger(manifest.size) || manifest.size < 64 || manifest.size > 1048576) {
    throw new Error('Invalid native helper manifest');
  }
  const directory = fs.lstatSync(path.join(root, 'darwin-arm64'));
  const binaryPath = path.join(root, BINARY), binaryStat = fs.lstatSync(binaryPath);
  if (!directory.isDirectory() || !binaryStat.isFile() || binaryStat.size !== manifest.size
    || process.platform !== 'win32' && (!(binaryStat.mode & 0o111) || binaryStat.mode & 0o022)) {
    throw new Error('Invalid native helper file');
  }
  const binary = fs.readFileSync(binaryPath);
  if (!fs.lstatSync(path.join(sourceRoot, 'scripts')).isDirectory()) throw new Error('Invalid native helper source directory');
  const sourcePath = path.join(sourceRoot, SOURCE), sourceStat = fs.lstatSync(sourcePath);
  if (!sourceStat.isFile() || sourceStat.size > 262144) throw new Error('Invalid native helper source');
  if (binary.readUInt32LE(0) !== 0xfeedfacf || binary.readUInt32LE(4) !== 0x0100000c || binary.readUInt32LE(12) !== 2
    || digest(binary) !== manifest.sha256 || digest(fs.readFileSync(sourcePath)) !== manifest.sourceSha256) {
    throw new Error('Native helper content does not match source/manifest');
  }
  return { schemaVersion: 1, platform: 'darwin', arch: 'arm64', protocolVersion: 1, path: BINARY, source: SOURCE,
    sha256: manifest.sha256, sourceSha256: manifest.sourceSha256, size: manifest.size };
}

function stageBundle(root, destination, sourceRoot) {
  if (process.platform === 'win32') throw new Error('Native helper staging requires POSIX archive modes');
  const manifest = inspectBundle(root, sourceRoot);
  fs.mkdirSync(path.join(destination, 'darwin-arm64'), { recursive: true });
  fs.copyFileSync(path.join(root, BINARY), path.join(destination, BINARY));
  fs.chmodSync(path.join(destination, BINARY), 0o755);
  fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  inspectBundle(destination, sourceRoot);
  return manifest;
}

module.exports = { BINARY, SOURCE, digest, inspectBundle, stageBundle };
