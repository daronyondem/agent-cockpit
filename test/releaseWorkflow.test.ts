import fs from 'fs';
import path from 'path';

const workflowPath = path.join(process.cwd(), '.github/workflows/release.yml');

function indexOfOrThrow(source: string, needle: string): number {
  const index = source.indexOf(needle);
  if (index < 0) throw new Error(`Missing workflow text: ${needle}`);
  return index;
}

describe('release workflow', () => {
  const source = fs.readFileSync(workflowPath, 'utf8').replace(/\r\n/g, '\n');

  test('runs platform smoke jobs before publishing release assets', () => {
    expect(source).toContain('windows-smoke:');
    expect(source).toContain('runs-on: windows-latest');
    expect(source).toContain('linux-smoke:');
    expect(source).toContain('runs-on: ubuntu-latest');
    expect(source).toContain('fetch-depth: 0');
    expect(source).toContain('smoke_only:');
    expect(source).toContain('needs: [windows-smoke, linux-smoke, macos-native-helper]');
    expect(source).toContain('if: ${{ !inputs.smoke_only }}');
    expect(source).toContain('test/updateService.test.ts -t Windows');
    expect(source).toContain('Parse Windows installer');
    expect(source).toContain('Package release on Windows');
    expect(source).toContain('Exercise Windows installer');
    expect(source).toContain('-Channel dev -DevDir $devDir -InstallDir $installDir -InstallNode -SkipOpen -Port $port');
    expect(source).toContain('schtasks.exe /Query /TN AgentCockpit');
    expect(source).toContain('Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$port/auth/setup"');
    expect(source).toContain('Invoke-RestMethod -TimeoutSec 5 -Uri "http://127.0.0.1:$port/api/chat/install/doctor"');
    expect(source).toContain("foreach ($checkId in @('node', 'npm', 'pm2'))");
    expect(source).toContain('Install doctor required check failed');
    expect(source).toContain('test/updateService.test.ts -t Linux');
    expect(source).toContain('Parse Linux installer');
    expect(source).toContain('Package release on Linux');
    expect(source).toContain('Exercise Linux installer');
    expect(source).toContain('bash -n scripts/install-linux.sh');
    expect(source).toContain('./scripts/install-linux.sh --channel dev --dev-dir "$devDir" --install-dir "$installDir" --install-node --skip-open --port "$port"');
    expect(source).toContain('test -f "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/agent-cockpit.service"');
    expect(source).toContain('systemctl --user disable agent-cockpit.service');
    expect(source).toContain("node - \"$port\" <<'NODE'");
    expect(source).toContain("for (const id of ['node', 'npm', 'pm2'])");
    expect(source).toContain('Install doctor request timed out');
    expect(source).toContain('"dist/release/install-linux.sh"');
  });

  test('builds Windows smoke release assets before packaging', () => {
    const windowsJob = indexOfOrThrow(source, 'windows-smoke:');
    const webBuild = indexOfOrThrow(source, '- run: npm run web:build');
    const mobileBuild = indexOfOrThrow(source, '- run: npm run mobile:build');
    const packageStep = indexOfOrThrow(source, '- name: Package release on Windows');
    const installerStep = indexOfOrThrow(source, '- name: Exercise Windows installer');

    expect(webBuild).toBeGreaterThan(windowsJob);
    expect(mobileBuild).toBeGreaterThan(windowsJob);
    expect(webBuild).toBeLessThan(packageStep);
    expect(mobileBuild).toBeLessThan(packageStep);
    expect(packageStep).toBeLessThan(installerStep);
    expect(source).toContain('npm run release:package -- --version 0.0.0-windows-smoke');
    expect(source).toContain("['app-tarball','linux','tar.gz']");
    expect(source).toContain("['linux-installer','linux',undefined]");
  });

  test('builds Linux smoke release assets before packaging', () => {
    const linuxJob = indexOfOrThrow(source, 'linux-smoke:');
    const packageStep = indexOfOrThrow(source, '- name: Package release on Linux');
    const installerStep = indexOfOrThrow(source, '- name: Exercise Linux installer');
    const linuxPackageCommand = indexOfOrThrow(source, 'npm run release:package -- --version 0.0.0-linux-smoke');

    expect(packageStep).toBeGreaterThan(linuxJob);
    expect(linuxPackageCommand).toBeGreaterThan(packageStep);
    expect(packageStep).toBeLessThan(installerStep);
    expect(source).toContain("['app-tarball','linux','tar.gz']");
    expect(source).toContain("['linux-installer','linux',undefined]");
  });

  test('rebuilds production clients and checks the budget after tests before packaging', () => {
    const releaseJob = source.slice(indexOfOrThrow(source, '\n  release:\n'));
    const tests = indexOfOrThrow(releaseJob, '- run: npm test\n');
    const rebuild = indexOfOrThrow(releaseJob, '- name: Rebuild release assets after tests');
    const packageStep = indexOfOrThrow(releaseJob, '- name: Package release with verified native helper\n');
    expect(tests).toBeLessThan(rebuild);
    expect(rebuild).toBeLessThan(packageStep);
    const finalBuild = releaseJob.slice(rebuild, packageStep);
    expect(indexOfOrThrow(finalBuild, 'npm run web:build')).toBeLessThan(indexOfOrThrow(finalBuild, 'npm run web:budget'));
    expect(finalBuild).toContain('npm run mobile:build');
  });

  test('builds on native arm64 runner and restores transferred executable mode before opt-in packaging', () => {
    const helperJob = source.slice(indexOfOrThrow(source, '\n  macos-native-helper:\n'), indexOfOrThrow(source, '\n  windows-smoke:\n'));
    expect(helperJob).toContain('runs-on: macos-15'); expect(helperJob).toContain('actions/upload-artifact@v7');
    expect(helperJob).toContain('npm run native:antigravity:build'); expect(helperJob).toContain('name: antigravity-native');
    const release = source.slice(indexOfOrThrow(source, '\n  release:\n'));
    expect(release).toContain('actions/download-artifact@v7');
    const download = indexOfOrThrow(release, '- name: Download verified native helper bundle');
    const chmod = indexOfOrThrow(release, 'chmod 755 "$RUNNER_TEMP/antigravity-native/darwin-arm64/antigravity-process-inspector"');
    const packageCommand = indexOfOrThrow(release, 'npm run release:package');
    expect(download).toBeLessThan(chmod); expect(chmod).toBeLessThan(packageCommand);
    expect(release).toContain('--native-helper-dir "$RUNNER_TEMP/antigravity-native"');
  });
});
