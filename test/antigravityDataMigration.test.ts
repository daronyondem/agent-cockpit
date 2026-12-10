import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import type { CliProfile } from '../src/types';
import { DataMigrationService } from '../src/services/dataMigrationService';
import { SettingsService } from '../src/services/settingsService';
import { ANTIGRAVITY_MIGRATION_WARNING } from '../src/services/antigravityMigration';
import { createChatRouterEnv, destroyChatRouterEnv } from './helpers/chatEnv';

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'antigravity bundle '));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

test('Antigravity profiles, conversations, media, usage and explicit processor choices survive full replacement with exact REPLACE confirmation and backup', async () => {
  const sourceRoot = path.join(root, 'source');
  const command = path.join(root, 'external agy');
  await fs.writeFile(command, `#!/bin/sh\ntouch '${root}/executed'\n`, { mode: 0o700 });
  await fs.mkdir(path.join(sourceRoot, 'chat'), { recursive: true });

  const profiles: CliProfile[] = [
    { id: 'agy-main', name: 'Primary Antigravity', harness: 'antigravity', authMode: 'account', command, createdAt: '', updatedAt: '' },
    { id: 'agy-disabled', name: 'Disabled Antigravity', harness: 'antigravity', authMode: 'account', disabled: true, createdAt: '', updatedAt: '' },
    { id: 'agy-configdir', name: 'Misconfigured Antigravity', harness: 'antigravity', authMode: 'account',
      configDir: path.join(root, 'external-config'), command, createdAt: '', updatedAt: '' },
  ];

  const savedSettings = await new SettingsService(path.join(sourceRoot, 'chat')).saveSettings({
    theme: 'dark',
    sendBehavior: 'enter',
    systemPrompt: 'Global instructions',
    cliProfiles: profiles,
    defaultBackend: 'antigravity',
    defaultCliProfileId: 'agy-main',
    defaultModel: 'gemini-3.8-flash',
    defaultEffort: 'high',
    memory: { cliProfileId: 'agy-disabled' },
    knowledgeBase: {
      ingestionCliProfileId: 'agy-main', ingestionCliModel: 'gemini-3.8-flash', ingestionCliEffort: 'low',
      digestionCliProfileId: 'agy-main', dreamingCliProfileId: 'missing-profile',
    },
    workspaceContext: { cliProfileId: 'agy-main', cliModel: 'gemini-3.8-flash', cliEffort: 'medium' },
  });

  const files: Record<string, string> = {
    'chat/workspaces/registry/index.json': JSON.stringify({
      workspaceId: 'ws-agy',
      workspacePath: root,
      conversations: [{
        id: 'conv-agy', backend: 'antigravity', cliProfileId: 'agy-main',
        model: 'gemini-3.8-flash', effort: 'low', currentSessionId: 'cockpit-session-1',
        messageQueue: [{ content: 'queued image follow-up', attachments: [{ name: 'chart.png' }] }],
        sessions: [{ number: 1, sessionId: 'cockpit-session-1', externalSessionId: 'native-agy-session-1', active: true }],
      }],
    }),
    'chat/workspaces/registry/conv-agy/session-1.json': JSON.stringify({
      sessionNumber: 1, sessionId: 'cockpit-session-1', startedAt: '2026-12-08T00:00:00.000Z', endedAt: null,
      messages: [{ role: 'assistant', content: 'Persisted Antigravity answer' }],
    }),
    'chat/artifacts/conv-agy/chart.png': 'immutable png bytes',
    'chat/workspaces/registry/memory/files/note.md': 'governed memory note',
    'chat/workspaces/registry/workspace-context/projects.md': 'context summary',
    'chat/workspaces/registry/routines/items/daily/routine.md': 'routine definition',
    'chat/usage-ledger.json': JSON.stringify({
      days: [{ date: '2026-12-08', records: [{ backend: 'antigravity', model: 'gemini-3.8-flash',
        usage: { inputTokens: 20, outputTokens: 6, cacheReadTokens: 4, cacheWriteTokens: 2, costUsd: 0, costSource: 'none' } }] }],
    }),
    'auth/owner.json': '{"owner":true}',
  };
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(sourceRoot, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }

  const runtimeDirs = [
    'agent-cockpit-antigravity-check-Ab123z',
    'nested/cockpit-antigravity-native-Aa123z',
    'nested/ag-mcp-gov-Zz123a',
    'nested/ag-ui-Bb123y',
    'nested/agy-packaging-Cc123x',
  ];
  for (const dir of runtimeDirs) {
    await fs.mkdir(path.join(sourceRoot, dir), { recursive: true });
    await fs.writeFile(path.join(sourceRoot, dir, 'compatibility-report.json'), '{"transient":true}');
  }

  const source = new DataMigrationService({ dataRoot: sourceRoot, appVersion: '0.4.175' });
  const bundle = await source.createExportBundle();
  expect(bundle.manifest.warnings).toContain(ANTIGRAVITY_MIGRATION_WARNING);
  expect(bundle.manifest.excluded).toEqual(expect.arrayContaining(runtimeDirs));
  expect(bundle.manifest.files.map(file => file.path)).toEqual(expect.arrayContaining(Object.keys(files)));
  expect(bundle.manifest.files).toHaveLength(Object.keys(files).length + 1);

  // Exercise the real HTTP import routes: preview, non-REPLACE rejection, exact REPLACE confirmation, apply, and GET /migration/checks.
  const restart = jest.fn(async () => ({ success: true }));
  const env = await createChatRouterEnv({ configureDefaultCli: false, updateService: { restart, stop: jest.fn() } });
  const destRoot = path.join(env.tmpDir, 'data');
  await fs.mkdir(destRoot, { recursive: true });
  await fs.writeFile(path.join(destRoot, 'old.txt'), 'destination before replace');
  try {
    const bundleBytes = await fs.readFile(bundle.filePath);
    const uploaded = await env.multipartRequest(
      'POST', '/api/chat/migration/import/preview', 'bundle', 'export.acexport', 'application/octet-stream', bundleBytes,
    );
    expect(uploaded.status).toBe(200);
    const uploadId = uploaded.body.uploadId as string;
    expect(uploaded.body.warnings).toContain(ANTIGRAVITY_MIGRATION_WARNING);

    const wrongConfirm = await env.request('POST', '/api/chat/migration/import/confirm', { uploadId, confirmation: 'replace' });
    expect(wrongConfirm.status).toBe(400);
    expect(restart).not.toHaveBeenCalled();
    expect(await fs.readFile(path.join(destRoot, 'old.txt'), 'utf8')).toBe('destination before replace');

    const scheduled = await env.request('POST', '/api/chat/migration/import/confirm', { uploadId, confirmation: 'REPLACE' });
    expect(scheduled.status).toBe(200);
    expect(scheduled.body.pending).toBe(true);
    expect(restart).toHaveBeenCalledTimes(1);
    const backupPath = scheduled.body.backupPath as string;
    expect(DataMigrationService.applyPendingImport(destRoot)).toEqual({ applied: true, backupPath });
    expect(await fs.readFile(path.join(backupPath, 'old.txt'), 'utf8')).toBe('destination before replace');
    await expect(fs.stat(path.join(destRoot, 'old.txt'))).rejects.toMatchObject({ code: 'ENOENT' });

    for (const [relative, content] of Object.entries(files)) {
      expect(await fs.readFile(path.join(destRoot, relative), 'utf8')).toBe(content);
    }
    for (const dir of runtimeDirs) {
      await expect(fs.stat(path.join(destRoot, dir))).rejects.toMatchObject({ code: 'ENOENT' });
    }

    const restored = await new SettingsService(path.join(destRoot, 'chat')).getSettings();
    expect(restored.cliProfiles?.map(item => ({ ...item, updatedAt: undefined })))
      .toEqual(savedSettings.cliProfiles?.map(item => ({ ...item, updatedAt: undefined })));
    expect(restored).toMatchObject({
      defaultBackend: 'antigravity',
      defaultCliProfileId: 'agy-main',
      defaultModel: 'gemini-3.8-flash',
      defaultEffort: 'high',
      memory: { cliProfileId: 'agy-disabled' },
      knowledgeBase: {
        ingestionCliProfileId: 'agy-main', ingestionCliModel: 'gemini-3.8-flash', ingestionCliEffort: 'low',
        digestionCliProfileId: 'agy-main', dreamingCliProfileId: 'missing-profile',
      },
      workspaceContext: { cliProfileId: 'agy-main', cliModel: 'gemini-3.8-flash', cliEffort: 'medium' },
    });

    const destination = new DataMigrationService({ dataRoot: destRoot, appVersion: '0.4.175' });
    const checks = await destination.runPostImportChecks();
    expect(checks.tools.cliProfiles[0]).toMatchObject({ status: 'warning', message: expect.stringContaining('Check login') });
    expect(checks.tools.cliProfiles[1]).toMatchObject({ status: 'skipped' });
    expect(checks.tools.cliProfiles[2]).toMatchObject({
      status: 'warning',
      detail: path.join(root, 'external-config'),
      message: expect.stringContaining('shared terminal authentication'),
    });
    await expect(fs.stat(path.join(root, 'executed'))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await destroyChatRouterEnv(env);
  }
});

test('unset defaultCliProfileId never auto-promotes an imported Antigravity profile on read', async () => {
  const dataRoot = path.join(root, 'no-promote');
  await fs.mkdir(path.join(dataRoot, 'chat'), { recursive: true });
  await fs.writeFile(path.join(dataRoot, 'chat/settings.json'), JSON.stringify({
    cliProfiles: [{ id: 'agy-only', name: 'Only Antigravity', vendor: 'antigravity', authMode: 'account', createdAt: '', updatedAt: '' }],
  }));
  const service = new DataMigrationService({ dataRoot, appVersion: '0.4.175' });
  const bundle = await service.createExportBundle();
  expect(bundle.manifest.warnings).toContain(ANTIGRAVITY_MIGRATION_WARNING);
  const restored = await new SettingsService(path.join(dataRoot, 'chat')).getSettings();
  expect(restored.cliProfiles?.[0]?.harness).toBe('antigravity');
  expect(restored.defaultCliProfileId).toBeUndefined();
});

test.each([
  'agent-cockpit-antigravity-check-Ab123z',
  'cockpit-antigravity-native-Ab123z',
  'ag-mcp-gov-Ab123z',
  'ag-ui-Ab123z',
  'empty-directory',
  'manifest-only',
])('rejects imported Antigravity temporary runtime material (%s) even with valid checksums', async kind => {
  const folder = kind === 'empty-directory' ? 'ag-ui-Ab123z' : kind === 'manifest-only' ? 'agent-cockpit-antigravity-check-Ab123z' : kind;
  const relative = `nested/${folder}/compatibility-report.json`;
  const content = '{"transient":true}';
  const service = new DataMigrationService({ dataRoot: path.join(root, 'data'), appVersion: 'test' });
  const bundle = await service.createExportBundle();
  const zip = new AdmZip(bundle.filePath);
  if (kind === 'empty-directory') {
    zip.addFile(`data/nested/${folder}/`, Buffer.alloc(0));
  } else {
    bundle.manifest.files.push({
      path: relative,
      bytes: content.length,
      sha256: crypto.createHash('sha256').update(content).digest('hex'),
    });
    bundle.manifest.counts.files++;
    bundle.manifest.counts.bytes += content.length;
    if (kind !== 'manifest-only') zip.addFile(`data/${relative}`, Buffer.from(content));
    zip.updateFile('manifest.json', Buffer.from(JSON.stringify(bundle.manifest)));
  }
  const upload = path.join(root, `${kind}.acexport`);
  zip.writeZip(upload);
  const id = await service.saveImportUpload(upload);
  await expect(service.scheduleImport(id)).rejects.toThrow('transient Google Antigravity runtime data');
  expect(service.getStatus().pendingImport).toBe(false);
});

test('tampered Antigravity settings bytes fail checksum validation without mutating active data', async () => {
  const dataRoot = path.join(root, 'data');
  await fs.mkdir(path.join(dataRoot, 'chat'), { recursive: true });
  const settingsFile = path.join(dataRoot, 'chat/settings.json');
  await fs.writeFile(settingsFile, '{"cliProfiles":[{"harness":"antigravity","name":"before"}]}');
  const service = new DataMigrationService({ dataRoot, appVersion: 'test' });
  const bundle = await service.createExportBundle();
  const zip = new AdmZip(bundle.filePath);
  zip.updateFile('data/chat/settings.json', Buffer.from('{"cliProfiles":[{"harness":"antigravity","name":"after!"}]}'));
  const upload = path.join(root, 'tampered.acexport');
  zip.writeZip(upload);
  await expect(service.scheduleImport(await service.saveImportUpload(upload))).rejects.toThrow('checksum mismatch');
  expect(await fs.readFile(settingsFile, 'utf8')).toContain('before');
  expect(service.getStatus().pendingImport).toBe(false);
});
