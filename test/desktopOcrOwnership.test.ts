/** @jest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { loadFrontendModule } from './mobileModuleLoader';

const image = { id: 'image', status: 'done', result: { name: 'image.png', path: '/fixture/image.png', kind: 'image' } };
const state = (id: string) => ({ conv: { id, backend: 'antigravity', cliProfileId: 'native-profile' }, input: 'newer draft',
  pendingAttachments: [image], queue: [], composerBackend: 'antigravity', composerModel: 'gemini-3.8-flash' });
const store = { ocrAttachment: jest.fn(), setInput: jest.fn(), getState: jest.fn(() => state('first')) };
const toast = { error: jest.fn() };
const { ChatComposer } = loadFrontendModule('web/AgentCockpitWeb/src/chat/composer.jsx', {
  react: { ...require('react'), lazy: () => () => null }, 'react/jsx-runtime': require('react/jsx-runtime'),
  '../../../../src/contracts/backendCapabilities': require('../src/contracts/backendCapabilities'),
  '../icons.jsx': { Ico: new Proxy({}, { get: () => () => null }) }, '../streamStore.js': { StreamStore: store },
  '../dialog.jsx': { useDialog: () => ({}) }, '../toast.jsx': { useToasts: () => toast },
  '../shellState.jsx': { useConversationSelector: (id: string) => state(id), useBackendList: () => [],
    useCliProfileSettings: () => ({ profiles: [] }), shallowEqual: () => true },
  '../goalState.js': {}, './chatHelpers.js': { workspaceRefForConv: () => null },
  './attachments.jsx': { AttTray: ({ onOcr }: any) => createElement('button', { onClick: () => onOcr(image) }, 'OCR') },
  './queue.jsx': {}, './composerNotifications.jsx': { ComposerNotifIcon: () => null,
    ComposerWorkspaceContextIcon: () => null, ComposerInstructionCompatibilityIcon: () => null, ComposerCliUpdateIcon: () => null },
}, { window, document, requestAnimationFrame: (callback: () => void) => callback() });

beforeEach(() => { jest.clearAllMocks(); (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });

test.each(['switch', 'unmount', 'retired'])('desktop composer ignores delayed OCR after %s', async mode => {
  const container = document.createElement('div'), root = createRoot(container);
  let resolve!: (value: string | null) => void;
  store.ocrAttachment.mockImplementationOnce(() => new Promise(yes => { resolve = yes; }));
  try {
    await act(async () => root.render(createElement(ChatComposer, { convId: 'first' })));
    await act(async () => (Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'OCR')!).click());
    if (mode === 'switch') await act(async () => root.render(createElement(ChatComposer, { convId: 'second' })));
    if (mode === 'unmount') await act(async () => root.unmount());
    await act(async () => resolve(mode === 'retired' ? null : 'late OCR'));
    expect(store.setInput).not.toHaveBeenCalled(); expect(toast.error).not.toHaveBeenCalled();
  } finally { if (mode !== 'unmount') await act(async () => root.unmount()); }
});

test('desktop composer inserts owned OCR into the current draft', async () => {
  const container = document.createElement('div'), root = createRoot(container);
  store.ocrAttachment.mockResolvedValueOnce('owned OCR');
  try {
    await act(async () => root.render(createElement(ChatComposer, { convId: 'first' })));
    await act(async () => (Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'OCR')!).click());
    expect(store.setInput).toHaveBeenCalledWith('first', expect.stringContaining('owned OCR'));
    expect(store.setInput.mock.calls[0][1]).toContain('newer draft'); expect(toast.error).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); }
});
