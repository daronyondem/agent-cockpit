import fs from 'fs/promises';
import path from 'path';
import type { CliProfile } from '../src/types';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';

describe('unavailable Antigravity application admission', () => {
  let env: ChatRouterEnv;
  const profile: CliProfile = { id: 'saved-antigravity', name: 'Saved Antigravity', harness: 'antigravity',
    authMode: 'server-configured', disabled: true, createdAt: '', updatedAt: '' };
  beforeEach(async () => {
    env = await createChatRouterEnv();
    const settings = await env.chatService.getSettings();
    await env.chatService.saveSettings({ ...settings, cliProfiles: [...settings.cliProfiles!, profile] });
  });
  afterEach(async () => { await destroyChatRouterEnv(env); });

  test('a rejected send does not persist a user message, issue MCP credentials or invoke a fallback', async () => {
    const conversation = await env.chatService.createConversation('Admission fixture');
    const persist = jest.spyOn(env.chatService, 'addMessage');
    const memory = jest.spyOn(env.memoryMcp, 'issueMemoryMcpSession');
    const send = jest.spyOn(env.mockBackend, 'sendMessage');
    const response = await env.request('POST', `/api/chat/conversations/${conversation.id}/message`, {
      content: 'Synthetic rejected input', cliProfileId: profile.id, backend: 'antigravity',
    });
    expect(response.status).toBe(400); expect(response.body.error).toMatch(/disabled/);
    expect(persist).not.toHaveBeenCalled(); expect(memory).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
    expect((await env.chatService.getConversation(conversation.id))?.messages).toEqual([]);
    expect(env.activeStreams.size).toBe(0);
  });

  test('metadata and new conversations fail unavailable without returning a fabricated backend', async () => {
    const response = await env.request('GET', `/api/chat/cli-profiles/${profile.id}/metadata`);
    expect(response.status).toBe(400); expect(response.body.error).toMatch(/disabled/);
    expect(response.body.backend).toBeUndefined(); expect(env.backendRegistry.get('antigravity')).toBeNull();
    await expect(env.chatService.createConversation('Blocked', undefined, 'antigravity', undefined, undefined, profile.id))
      .rejects.toThrow(/disabled/);
  });

  test('session reset cannot substitute another harness for an explicitly unavailable profile', async () => {
    await expect(env.chatService.resolveCliProfileRuntimeForSessionReset(profile.id, 'antigravity'))
      .rejects.toThrow(/disabled/);
    const settings = await env.chatService.getSettings();
    await env.chatService.saveSettings({ ...settings, cliProfiles: [profile], defaultCliProfileId: profile.id });
    await expect(env.chatService.resolveCliProfileRuntimeForSessionReset('missing-profile', 'claude-code'))
      .rejects.toThrow(/no enabled CLI profiles/);
    expect(env.mockBackend._oneShotCalls).toHaveLength(0);
  });

  test('instruction projection maps documented AGENTS.md compatibility without claiming a registered runtime', async () => {
    const workspace = path.join(env.tmpDir, 'instruction-fixture');
    await fs.mkdir(workspace); await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Synthetic instructions');
    const conversation = await env.chatService.createConversation('Instructions fixture', workspace);
    const compatibility = await env.chatService.getWorkspaceInstructionCompatibility(conversation.workspaceId);
    expect(compatibility?.harnesses.find(item => item.harness === 'antigravity')).toMatchObject({
      label: 'Google Antigravity', sourceId: 'agents', expectedPath: 'AGENTS.md', covered: true,
    });
    expect(env.backendRegistry.get('antigravity')).toBeNull();
  });

  test.each(['disabled', 'deleted'] as const)('a restored %s unavailable conversation only resets after an explicit runnable replacement is provided', async state => {
    const conversation = await env.chatService.createConversation('Restored fixture');
    await env.chatService.addMessage(conversation.id, 'user', 'Synthetic previous discussion', 'claude-code');
    const workspaceDirectory = path.dirname(path.dirname(env.chatService.getConversationSessionFilePath(conversation.workspaceId, conversation.id, 1)));
    const indexPath = path.join(workspaceDirectory, 'index.json');
    const index = JSON.parse(await fs.readFile(indexPath, 'utf8'));
    const stored = index.conversations.find((entry: { id: string }) => entry.id === conversation.id);
    stored.cliProfileId = profile.id; stored.backend = 'antigravity';
    await fs.writeFile(indexPath, JSON.stringify(index));
    if (state === 'disabled' || state === 'deleted') {
      const settings = await env.chatService.getSettings();
      await env.chatService.saveSettings({ ...settings, cliProfiles: settings.cliProfiles!
        .filter(item => state !== 'deleted' || item.id !== profile.id)
        .map(item => item.id === profile.id ? { ...item, disabled: true } : item) });
    }
    const summarize = jest.spyOn(env.mockBackend, 'generateSummary');
    const blocked = await env.request('POST', `/api/chat/conversations/${conversation.id}/reset`);
    expect(blocked.status).toBe(400); expect(blocked.body.error).toMatch(/disabled|not found|explicit|unknown backend|registered|replacement/i);
    expect(summarize).not.toHaveBeenCalled();
    expect((await env.chatService.getConversation(conversation.id))?.cliProfileId).toBe(profile.id);
    const explicit = await env.request('POST', `/api/chat/conversations/${conversation.id}/reset`, {
      cliProfileId: conversation.cliProfileId, backend: 'claude-code',
    });
    expect(explicit.status).toBe(200);
    expect(explicit.body.conversation).toMatchObject({ cliProfileId: conversation.cliProfileId, backend: 'claude-code' });
  });
});
