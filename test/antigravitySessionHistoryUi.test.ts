/** @jest-environment jsdom */
import { act, createElement, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { loadFrontendModule, loadMobileModule } from './mobileModuleLoader';

const mockApi = {
  chatUrl: (rel: string) => `/api/chat/${rel}`,
  fetch: jest.fn(),
  conv: {
    getSessions: jest.fn(),
    getSessionMessages: jest.fn(),
    sessionDownloadUrl: (convId: string, num: number) => `/api/chat/conversations/${convId}/sessions/${num}/download`,
  },
};

const { SessionsModal, buildSessionReadOnlyFiles } = loadFrontendModule('web/AgentCockpitWeb/src/sessionsModal.jsx', {
  react: require('react'),
  'react/jsx-runtime': require('react/jsx-runtime'),
  marked: { marked: { parse: (md: string) => `<p>${md}</p>` } },
  dompurify: { sanitize: (html: string) => html },
  './icons.jsx': { Ico: new Proxy({}, { get: () => () => null }) },
  './api.js': { AgentApi: mockApi },
  './dialog.jsx': { useDialog: () => ({ alert: jest.fn() }) },
  './chat/messageParsing.ts': require('../web/AgentCockpitWeb/src/chat/messageParsing'),
}, { window });

const { usePendingAttachments } = loadMobileModule('usePendingAttachments.ts', {
  react: require('react'),
  './appModel': loadMobileModule('appModel.ts'),
});
const { useSessionHistory } = loadMobileModule('useSessionHistory.ts', {
  react: require('react'),
  './appModel': loadMobileModule('appModel.ts'),
});
const { useFilePreview } = loadMobileModule('useFilePreview.ts', {
  react: require('react'),
  './api': { AgentAPIError: Error },
  './appModel': loadMobileModule('appModel.ts'),
});
const { useQueueEditor } = loadMobileModule('useQueueEditor.ts', {
  react: require('react'),
});

describe('A30 read-only session viewers and late-callback/attachment ownership', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  test('buildSessionReadOnlyFiles strips Uploaded files and FILE_DELIVERY markers into read-only cards and deduplicates artifacts', () => {
    const userParsed = buildSessionReadOnlyFiles('conv-1', {
      role: 'user',
      content: 'Check this chart\n\n[Uploaded files: /private/tmp/artifacts/conv-1/chart.png]',
    });
    expect(userParsed.cleanedText).toBe('Check this chart');
    expect(userParsed.files).toEqual([{
      key: 'upload:chart.png',
      label: 'chart.png',
      isImage: true,
      rawUrl: '/api/chat/conversations/conv-1/files/chart.png',
      downloadUrl: '/api/chat/conversations/conv-1/files/chart.png?mode=download',
      viewPath: null,
    }]);

    const assistantParsed = buildSessionReadOnlyFiles('conv-1', {
      role: 'assistant',
      content: 'Exported report.\n<!-- FILE_DELIVERY:/tmp/ws/report.csv -->',
      artifacts: [{ filename: 'report.csv', path: '/tmp/art/report.csv', kind: 'file' }],
    });
    expect(assistantParsed.cleanedText).toBe('Exported report.');
    expect(assistantParsed.files).toHaveLength(1);
    expect(assistantParsed.files[0]).toMatchObject({
      key: 'artifact:report.csv',
      label: 'report.csv',
      isImage: false,
      viewPath: 'conversations/conv-1/files/report.csv?mode=view',
    });
  });

  test('Desktop SessionsModal discards superseded session detail loads, renders System/streamError, and previews files read-only', async () => {
    let resolveFirst!: (val: unknown) => void;
    let resolveSecond!: (val: unknown) => void;
    mockApi.conv.getSessions.mockResolvedValue({
      sessions: [
        { number: 1, startedAt: '2026-12-09T00:00:00Z', messageCount: 2 },
        { number: 2, startedAt: '2026-12-09T01:00:00Z', messageCount: 2 },
      ],
    });
    mockApi.conv.getSessionMessages
      .mockImplementationOnce(() => new Promise(r => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise(r => { resolveSecond = r; }));
    mockApi.fetch.mockResolvedValue({ json: async () => ({ content: 'id,val\n1,99\n' }) });

    await act(async () => {
      root.render(createElement(SessionsModal, { open: true, convId: 'conv-1', onClose: jest.fn() }));
    });
    const viewButtons = Array.from(container.querySelectorAll('button')).filter(b => b.textContent === 'View');
    expect(viewButtons).toHaveLength(2);

    // Open Session 1, go Back before it resolves, then open Session 2 -> late Session 1 must NOT overwrite Session 2!
    await act(async () => { viewButtons[0].click(); });
    await act(async () => {
      Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('Back to Session List'))!.click();
    });
    const viewButtons2 = Array.from(container.querySelectorAll('button')).filter(b => b.textContent === 'View');
    await act(async () => { viewButtons2[1].click(); });

    await act(async () => {
      resolveFirst({ messages: [{ id: 'stale-1', role: 'assistant', content: 'STALE_SESSION_ONE' }] });
    });
    expect(container.textContent).not.toContain('STALE_SESSION_ONE');

    await act(async () => {
      resolveSecond({
        messages: [
          { id: 'sys-1', role: 'system', content: 'Session notice' },
          {
            id: 'asst-2',
            role: 'assistant',
            backend: 'antigravity',
            content: 'Report ready [Uploaded files: /secret/path/data.csv]',
            streamError: { message: 'Antigravity turn cancelled.', source: 'abort' },
          },
        ],
      });
    });
    expect(container.textContent).toContain('System');
    expect(container.textContent).toContain('Antigravity turn cancelled.');
    expect(container.textContent).not.toContain('/secret/path');
    expect(container.textContent).toContain('data.csv');

    // Click Preview on data.csv -> opens read-only text preview!
    const previewBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Preview')!;
    await act(async () => { previewBtn.click(); });
    expect(container.textContent).toContain('id,val');
  });

  test('Mobile usePendingAttachments aborts in-flight XHRs, preserves completed uploads on reset, and drops retired OCR errors', async () => {
    const abortMock = jest.fn();
    let rejectOcr!: (err: Error) => void;
    const client = {
      uploadFile: jest.fn((_convId: string, file: File, opts: any) => {
        if (file.name === 'inflight.png') {
          opts.onXhr({ abort: abortMock });
          return new Promise(() => {});
        }
        return Promise.resolve({ name: 'done.png', path: '/uploads/done.png', kind: 'image', size: 120 });
      }),
      deleteUpload: jest.fn().mockResolvedValue(undefined),
      ocrAttachment: jest.fn(() => new Promise((_res, rej) => { rejectOcr = rej; })),
    };

    let apiRef: any;
    let setModelRef!: (m: string) => void;
    function Harness() {
      const [conv, setConv] = useState<any>({ id: 'conv-a', currentSessionId: 's1' });
      const convRef = useRef(conv); convRef.current = conv;
      const [model, setModel] = useState('gemini-4-hydrogen');
      setModelRef = setModel;
      apiRef = usePendingAttachments({
        activeConversation: conv,
        activeConversationRef: convRef,
        clientRef: { current: client },
        selectedBackend: 'antigravity',
        selectedCliProfileId: 'ag-1',
        selectedModel: model,
        selectedEffort: 'low',
        setActiveConversation: setConv,
        applyServerMessage: jest.fn(),
        appendToDraft: jest.fn(),
      });
      return null;
    }

    await act(async () => { root.render(createElement(Harness)); });
    await act(async () => {
      await apiRef.handleAttachmentFiles([
        new File(['a'], 'done.png', { type: 'image/png' }),
        new File(['b'], 'inflight.png', { type: 'image/png' }),
      ]);
    });
    expect(apiRef.pendingAttachments).toHaveLength(2);

    // Start OCR on done.png, then change selectedModel BEFORE OCR rejects -> retired error must NOT mark error!
    const doneId = apiRef.pendingAttachments.find((a: any) => a.fileName === 'done.png').id;
    let ocrPromise!: Promise<void>;
    await act(async () => { ocrPromise = apiRef.ocrPendingAttachment(doneId); });
    await act(async () => { setModelRef('claude-sonnet'); });
    await act(async () => { rejectOcr(new Error('retired selection failure')); await ocrPromise; });
    expect(apiRef.pendingAttachments.find((a: any) => a.id === doneId).ocrStatus).toBeUndefined();

    // Retire transient work with preserveCompleted: true -> aborts inflight XHR and retains done.png!
    let retained: any[] = [];
    await act(async () => { retained = apiRef.retireTransientAttachmentWork({ preserveCompleted: true }); });
    expect(abortMock).toHaveBeenCalledTimes(1);
    expect(retained).toHaveLength(1);
    expect(retained[0].fileName).toBe('done.png');
  });

  test('Mobile useSessionHistory, useFilePreview, and useQueueEditor guard against late callbacks across close/switch', async () => {
    let resolveSessions!: (v: any) => void;
    let resolvePreview!: (v: any) => void;
    let resolveSaveQueue!: (v: any) => void;
    let activeConv: any = { id: 'conv-1', messageQueue: [{ content: 'q1' }] };

    let historyApi: any;
    let previewApi: any;
    let queueApi: any;
    let latestConvState: any = activeConv;

    function Harness() {
      const [conv, setConv] = useState<any>(activeConv);
      latestConvState = conv;
      historyApi = useSessionHistory({
        clientRef: { current: { getSessions: () => new Promise(r => { resolveSessions = r; }), getSessionMessages: jest.fn() } },
        getActiveConversation: () => activeConv,
        onError: jest.fn(),
      });
      previewApi = useFilePreview({ onError: jest.fn() });
      queueApi = useQueueEditor({
        activeConversation: conv,
        clientRef: { current: { saveQueue: () => new Promise(r => { resolveSaveQueue = r; }), clearQueue: jest.fn() } },
        setActiveConversation: (updater: any) => setConv((prev: any) => typeof updater === 'function' ? updater(prev) : updater),
        onError: jest.fn(),
      });
      return createElement('button', { onClick: () => setConv({ id: 'conv-2', messageQueue: [{ content: 'keep-conv-2' }] }) }, 'switch');
    }

    await act(async () => { root.render(createElement(Harness)); });

    // 1. Open sessions, close before resolve -> stays closed.
    let openP!: Promise<void>;
    await act(async () => { openP = historyApi.openSessions(); });
    await act(async () => { historyApi.closeSessions(); });
    await act(async () => { resolveSessions([{ number: 1 }]); await openP; });
    expect(historyApi.sessionsVisible).toBe(false);

    // 2. Open file preview, close before fetchPreview resolves -> stays null.
    let prevP!: Promise<void>;
    await act(async () => {
      prevP = previewApi.openFileReference({
        title: 'doc.md',
        path: '/doc.md',
        downloadURL: '/dl',
        isImage: false,
        fetchPreview: () => new Promise(r => { resolvePreview = r; }),
      });
    });
    await act(async () => { previewApi.closeFilePreview(); });
    await act(async () => { resolvePreview({ content: 'LATE_CONTENT' }); await prevP; });
    expect(previewApi.filePreview).toBeNull();

    // 3. Remove queued item on conv-1, switch to conv-2 before saveQueue resolves -> conv-2 queue untouched!
    let rmP!: Promise<void>;
    await act(async () => { rmP = queueApi.removeQueuedMessage(0); });
    activeConv = { id: 'conv-2', messageQueue: [{ content: 'keep-conv-2' }] };
    await act(async () => { container.querySelector('button')!.click(); });
    await act(async () => { resolveSaveQueue([]); await rmP; });
    expect(latestConvState).toEqual({ id: 'conv-2', messageQueue: [{ content: 'keep-conv-2' }] });
  });
});
