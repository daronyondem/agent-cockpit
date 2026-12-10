import fs from 'fs';
import os from 'os';
import path from 'path';
import { ANTIGRAVITY_REVIEWED_SHA256, ANTIGRAVITY_REVIEWED_VERSION } from './backends/antigravityRuntime';
import { isValidAntigravityVersion } from './backends/antigravityProtocol';

export const ANTIGRAVITY_INSTALL_DOCS = 'https://antigravity.google/docs/install/';
export const ANTIGRAVITY_INSTALL_MANIFEST_DEFAULT_URL = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/darwin_arm64.json';
export const ANTIGRAVITY_MACOS_ARM64_ARCHIVE_URL = 'https://github.com/google-antigravity/antigravity-cli/releases/download/1.5.9/agy_cli_mac_arm64.tar.gz';
export const ANTIGRAVITY_MACOS_ARM64_ARCHIVE_SHA256 = '51fb8eb7e18c53d4665f0043b761f04f4d0d4b2eb046bac6c2dcbe32473b5b2e';

export function antigravityInstallSupported(): boolean {
  return process.platform === 'darwin' && process.arch === 'arm64';
}

export function antigravityDefaultBinaryPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env.HOME || os.homedir(), '.local/bin/agy');
}

export function antigravityPassiveEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
  delete env.AUTO_UPDATER_TEST_MODE;
  return env;
}

export function discoverAntigravityCommand(env: NodeJS.ProcessEnv = process.env): string | null {
  const defaultTarget = antigravityDefaultBinaryPath(env);
  const name = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const pathCandidates = (env.PATH || '')
    .split(process.platform === 'win32' ? ';' : path.delimiter)
    .filter(directory => path.isAbsolute(directory))
    .map(directory => path.join(directory, name));
  const seen = new Set<string>();
  for (const candidate of [defaultTarget, ...pathCandidates]) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      fs.lstatSync(candidate);
      return candidate;
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function antigravityInstallArchiveUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.ANTIGRAVITY_INSTALL_ARCHIVE_URL?.trim() || ANTIGRAVITY_MACOS_ARM64_ARCHIVE_URL;
  if (/[\r\n\0]/.test(raw)) {
    throw new Error('Antigravity install archive URL must be a valid https:// or file:// URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Antigravity install archive URL must be a valid https:// or file:// URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'file:') {
    throw new Error('Antigravity install archive URL must be a valid https:// or file:// URL.');
  }
  return parsed.href;
}

export function antigravityInstallManifestUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.ANTIGRAVITY_INSTALL_MANIFEST_URL?.trim() || ANTIGRAVITY_INSTALL_MANIFEST_DEFAULT_URL;
  if (/[\r\n\0]/.test(raw)) {
    throw new Error('Antigravity install manifest URL must be a valid https://, file://, or loopback http:// URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Antigravity install manifest URL must be a valid https://, file://, or loopback http:// URL.');
  }
  const isLocalHttp = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'file:' && !isLocalHttp) {
    throw new Error('Antigravity install manifest URL must be a valid https://, file://, or loopback http:// URL.');
  }
  return parsed.href;
}

/** Installs the official standalone macOS arm64 binary when ~/.local/bin/agy is absent; never edits shell profiles. */
export function antigravityInstallCommand(env: NodeJS.ProcessEnv = process.env): string[] | null {
  if (!antigravityInstallSupported()) return null;
  const hasExplicitArchive = Boolean(env.ANTIGRAVITY_INSTALL_ARCHIVE_URL?.trim());
  if (hasExplicitArchive) {
    const archiveUrl = antigravityInstallArchiveUrl(env);
    const archiveSha256 = env.ANTIGRAVITY_INSTALL_ARCHIVE_SHA256?.trim() || ANTIGRAVITY_MACOS_ARM64_ARCHIVE_SHA256;
    const binarySha256 = env.ANTIGRAVITY_INSTALL_BINARY_SHA256?.trim()
      || (env.ANTIGRAVITY_INSTALL_ARCHIVE_SHA256?.trim() ? '' : ANTIGRAVITY_REVIEWED_SHA256);
    if (!/^[a-f0-9]{64}$/i.test(archiveSha256) || (binarySha256 && !/^[a-f0-9]{64}$/i.test(binarySha256))) {
      throw new Error('Antigravity install SHA-256 override must be a 64-character hex digest.');
    }
    return ['sh', '-c', [
      'set -eu',
      'target_dir="$HOME/.local/bin"',
      'target_bin="$target_dir/agy"',
      'if [ -e "$target_bin" ] || [ -L "$target_bin" ]; then',
      '  echo "Refusing to overwrite existing Antigravity binary at $target_bin." >&2',
      '  exit 1',
      'fi',
      'stage_dir=$(mktemp -d "${TMPDIR:-/tmp}/ag-install-stage.XXXXXX")',
      'chmod 700 "$stage_dir"',
      'trap \'rm -rf "$stage_dir"\' EXIT',
      `curl -qfsSL --connect-timeout 30 --max-time 300 ${shellSingleQuote(archiveUrl)} -o "$stage_dir/agy.tar.gz"`,
      'actual_archive=$((command -v shasum >/dev/null 2>&1 && shasum -a 256 "$stage_dir/agy.tar.gz" || sha256sum "$stage_dir/agy.tar.gz") | awk \'{print $1}\')',
      `[ "$actual_archive" = "${archiveSha256.toLowerCase()}" ] || { echo "Antigravity archive SHA-256 mismatch." >&2; exit 1; }`,
      'tar -xzf "$stage_dir/agy.tar.gz" -C "$stage_dir" antigravity',
      ...(binarySha256 ? [
        'actual_bin=$((command -v shasum >/dev/null 2>&1 && shasum -a 256 "$stage_dir/antigravity" || sha256sum "$stage_dir/antigravity") | awk \'{print $1}\')',
        `[ "$actual_bin" = "${binarySha256.toLowerCase()}" ] || { echo "Antigravity binary SHA-256 mismatch." >&2; exit 1; }`,
      ] : []),
      'mkdir -p "$target_dir"',
      'chmod 755 "$stage_dir/antigravity"',
      'xattr -d com.apple.quarantine "$stage_dir/antigravity" 2>/dev/null || true',
      'mv -n "$stage_dir/antigravity" "$target_bin"',
      '[ ! -e "$stage_dir/antigravity" ] && [ -x "$target_bin" ]',
    ].join('\n')];
  }

  const manifestUrl = antigravityInstallManifestUrl(env);
  return ['sh', '-c', [
    'set -eu',
    'target_dir="$HOME/.local/bin"',
    'target_bin="$target_dir/agy"',
    'if [ -e "$target_bin" ] || [ -L "$target_bin" ]; then',
    '  echo "Refusing to overwrite existing Antigravity binary at $target_bin." >&2',
    '  exit 1',
    'fi',
    'stage_dir=$(mktemp -d "${TMPDIR:-/tmp}/ag-install-stage.XXXXXX")',
    'chmod 700 "$stage_dir"',
    'trap \'rm -rf "$stage_dir"\' EXIT',
    `manifest_json=$(curl -qfsSL --connect-timeout 30 --max-time 60 ${shellSingleQuote(manifestUrl)})`,
    'archive_url=$(printf "%s" "$manifest_json" | sed -n \'s/.*"url"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p\' | head -n 1)',
    'expected_sha512=$(printf "%s" "$manifest_json" | sed -n \'s/.*"sha512"[[:space:]]*:[[:space:]]*"\\([0-9a-fA-F]\\{128\\}\\)".*/\\1/p\' | head -n 1 | tr \'A-F\' \'a-f\')',
    '[ -n "$archive_url" ] && [ -n "$expected_sha512" ] || { echo "Invalid Antigravity release manifest." >&2; exit 1; }',
    'case "$archive_url" in https://*|file://*|http://127.0.0.1:*|http://localhost:*) ;; *) echo "Unsupported Antigravity archive URL." >&2; exit 1 ;; esac',
    'curl -qfsSL --connect-timeout 30 --max-time 300 "$archive_url" -o "$stage_dir/agy.tar.gz"',
    'actual_sha512=$((command -v shasum >/dev/null 2>&1 && shasum -a 512 "$stage_dir/agy.tar.gz" || sha512sum "$stage_dir/agy.tar.gz") | awk \'{print $1}\' | tr \'A-F\' \'a-f\')',
    '[ "$actual_sha512" = "$expected_sha512" ] || { echo "Antigravity archive SHA-512 mismatch." >&2; exit 1; }',
    'tar -xzf "$stage_dir/agy.tar.gz" -C "$stage_dir" antigravity',
    'mkdir -p "$target_dir"',
    'chmod 755 "$stage_dir/antigravity"',
    'xattr -d com.apple.quarantine "$stage_dir/antigravity" 2>/dev/null || true',
    'mv -n "$stage_dir/antigravity" "$target_bin"',
    '[ ! -e "$stage_dir/antigravity" ] && [ -x "$target_bin" ]',
  ].join('\n')];
}

export function parseAntigravityCliVersion(stdout: string): string | null {
  const line = stdout.split(/\r?\n/).find(Boolean)?.trim() || '';
  const match = line.match(/^v?(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?)$/);
  return match && isValidAntigravityVersion(match[1]) ? match[1] : null;
}

export function antigravityVersionMatchesReviewed(stdout: string): boolean {
  return parseAntigravityCliVersion(stdout) === ANTIGRAVITY_REVIEWED_VERSION;
}
