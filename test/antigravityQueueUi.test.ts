/** @jest-environment jsdom */
import { act, createElement, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadFrontendModule, loadMobileModule } from './mobileModuleLoader';

const profile = { id: 'antigravity-local', harness: 'antigravity' };
const selectedModel = 'antigravity-reviewed-model';
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
class APIError extends Error { status = 500; }
const { useSendPipeline } = loadMobileModule('useSendPipeline.ts', { react: require('react'),
  './api': { AgentAPIError: APIError }, './appModel': loadMobileModule('appModel.ts') });
async function mobileFixture(streaming = true, interrupted = false) {
  const api = { saveQueue: jest.fn(async (_id, queue) => queue), sendInput: jest.fn(),
    sendMessage: jest.fn(async (_id: string, body: any) => ({ userMessage: { id: 'accepted', role: 'user', content: body.content }, streamReady: true })) };
  const onError = jest.fn(), root = createRoot(document.createElement('div'));
  let view: any;
  function Harness() {
    const [conversation, setConversation] = useState({ id: 'fixture', backend: profile.harness, cliProfileId: profile.id,
      model: selectedModel, effort: 'high', messageQueue: [{ content: 'Queued follow-up' }],
      messages: interrupted ? [{ id: 'interrupted', role: 'assistant', streamError: 'Aborted by user' }] : [] });
    const [draft, setDraft] = useState('Unsent draft'), [isStreaming, setStreaming] = useState(streaming);
    const [interaction, setInteraction] = useState<any>(null), [answer, setAnswer] = useState('');
    const [error, setError] = useState<string | null>(null);
    const activeRef = useRef(conversation); activeRef.current = conversation;
    const pipeline = useSendPipeline({ activeConversation: conversation, activeConversationRef: activeRef, clientRef: { current: api },
      draft, setDraft, pendingAttachments: [], setPendingAttachments: jest.fn(), hasUploadingAttachments: false,
      pendingInteraction: interaction, setPendingInteraction: setInteraction, interactionAnswer: answer, setInteractionAnswer: setAnswer,
      loading: false, isStreaming, goalMode: false, goalCapable: false, selectedBackendID: profile.harness, selectedBackend: profile.harness,
      selectedCliProfileId: profile.id, selectedModel, selectedEffort: 'high', serviceTierEnabled: false, onError,
      setErrorMessage: setError, setActiveConversation: setConversation, setStreamText: jest.fn(), setShowStreamPlaceholder: jest.fn(),
      setIsStreaming: setStreaming, setActiveStreamIDs: jest.fn(), startStream: () => setStreaming(true),
      markStreamFinished: () => setStreaming(false), recoverActiveStream: async () => false });
    view = { ...pipeline, conversation, setConversation, draft, setDraft, interaction, setInteraction, error, setStreaming };
    return null;
  }
  await act(async () => root.render(createElement(Harness)));
  return { get view() { return view; }, api, onError, close: async () => { await act(async () => root.unmount()); } };
}

class FakeSocket {
  static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
  readyState = 0; onmessage: ((event: { data: string }) => void) | null = null;
  constructor(_url: string) {}
  addEventListener(type: string, callback: () => void) {
    if (type === 'open') queueMicrotask(() => { this.readyState = FakeSocket.OPEN; callback(); });
  }
  dispatch(frame: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(frame) }); }
  close() { this.readyState = FakeSocket.CLOSED; }
}
const response = (body: unknown) => ({ json: async () => body });
async function desktopFixture() {
  const conversation = { id: 'fixture', backend: profile.harness, cliProfileId: profile.id, model: selectedModel, effort: 'high', messages: [], messageQueue: [] };
  const api = { chatWsUrl: () => 'ws://fixture/antigravity',
    fetch: jest.fn(async (url: string, options?: any) => response(url.endsWith('/message')
      ? { userMessage: { id: 'accepted', role: 'user', content: options.body.content, backend: profile.harness } } : conversation)),
    abortConversation: jest.fn().mockResolvedValue({ aborted: true }), getActiveStreams: jest.fn().mockResolvedValue([]),
    markConversationUnread: jest.fn().mockResolvedValue({}) };
  const usage = { refresh: jest.fn() };
  const { StreamStore: store } = loadFrontendModule('web/AgentCockpitWeb/src/streamStore.js', {
    '../../../src/contracts/goals': require('../src/contracts/goals'), './api.js': { AgentApi: api },
    './planUsageStore.js': { PlanUsageStore: usage }, './kiroPlanUsageStore.js': { KiroPlanUsageStore: usage },
    './grokPlanUsageStore.js': { GrokPlanUsageStore: usage }, './codexPlanUsageStore.js': { CodexPlanUsageStore: usage },
    './copilotPlanUsageStore.js': { CopilotPlanUsageStore: usage },
    './goalState.js': require('../web/AgentCockpitWeb/src/goalState.js'),
    './stream/streamFrameReducer.ts': require('../web/AgentCockpitWeb/src/stream/streamFrameReducer'),
  }, { WebSocket: FakeSocket, setTimeout, clearTimeout, console: { log: jest.fn() }, window: undefined });
  await store.load('fixture'); await store.ensureWsOpen('fixture');
  const socket = store.getState('fixture').ws as FakeSocket;
  store.setComposerCliProfile('fixture', profile.id, profile.harness);
  store.setComposerModel('fixture', selectedModel); store.setComposerEffort('fixture', 'high');
  api.fetch.mockClear();
  return { store, socket, api, conversation, messages: () => api.fetch.mock.calls.filter(([url]) => url.endsWith('/message')),
    close: () => store.closeWs('fixture') };
}

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers({ doNotFake: ['queueMicrotask'] }); });
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

test.each([false, true]) ('mobile deferred queue save excludes duplicates and preserves newer or failed drafts (failure=%s)', async failed => {
  const fixture = await mobileFixture(), saved = deferred<any[]>();
  fixture.api.saveQueue.mockImplementationOnce(() => saved.promise);
  try {
    let sending!: Promise<void>;
    await act(async () => { sending = fixture.view.sendDraft(); void fixture.view.sendDraft(); });
    expect(fixture.api.saveQueue).toHaveBeenCalledTimes(1); expect(fixture.view.isSending).toBe(true);
    expect(fixture.api.saveQueue.mock.calls[0][1]).toEqual([{ content: 'Queued follow-up' }, { content: 'Unsent draft', attachments: undefined }]);
    if (!failed) await act(async () => fixture.view.setDraft('Newer draft'));
    await act(async () => { if (failed) saved.reject(new Error('Queue unavailable'));
      else saved.resolve([{ content: 'Queued follow-up' }, { content: 'Unsent draft' }]); await sending; });
    expect(fixture.view.draft).toBe(failed ? 'Unsent draft' : 'Newer draft');
    expect(fixture.view.isSending).toBe(false); expect(fixture.api.sendMessage).not.toHaveBeenCalled();
    expect(fixture.api.sendInput).not.toHaveBeenCalled(); expect(fixture.onError).toHaveBeenCalledTimes(failed ? 1 : 0);
  } finally { await fixture.close(); }
});

test('mobile Stop during delayed enqueue cannot be undone by a pre-Stop captured handler or idle refresh', async () => {
  const fixture = await mobileFixture(), saved = deferred<any[]>();
  fixture.api.saveQueue.mockImplementationOnce(() => saved.promise);
  try {
    const staleDrain = fixture.view.drainNextQueuedMessage; let saving!: Promise<void>;
    await act(async () => { saving = fixture.view.sendDraft(); });
    fixture.view.suspendQueue('fixture');
    await act(async () => { fixture.view.setStreaming(false); fixture.view.setDraft('Newer draft after Stop'); });
    const queue = [{ content: 'Queued follow-up' }, { content: 'Unsent draft' }];
    await act(async () => { saved.resolve(queue); await saving; });
    await act(async () => staleDrain(fixture.view.conversation));
    expect(fixture.api.sendMessage).not.toHaveBeenCalled(); expect(fixture.view.conversation.messageQueue).toEqual(queue);
    expect(fixture.view.draft).toBe('Newer draft after Stop');
    await act(async () => { await Promise.all([staleDrain(fixture.view.conversation, true), staleDrain(fixture.view.conversation, true)]); });
    expect(fixture.api.sendMessage).toHaveBeenCalledTimes(1);
    expect(fixture.api.sendMessage.mock.calls[0][1]).toMatchObject({ content: 'Queued follow-up', backend: 'antigravity',
      cliProfileId: profile.id, model: selectedModel, effort: 'high' });
    expect(fixture.view.conversation.messageQueue).toEqual([{ content: 'Unsent draft' }]);
    expect(fixture.view.draft).toBe('Newer draft after Stop');
  } finally { await fixture.close(); }
});

test.each(['stop', 'question', 'switch']) ('mobile %s during deferred queue removal restores work and keeps current ownership', async mode => {
  const fixture = await mobileFixture(false), saved = deferred<any[]>();
  fixture.api.saveQueue.mockImplementationOnce(() => saved.promise);
  try {
    const original = fixture.view.conversation, staleDrain = fixture.view.drainNextQueuedMessage;
    let draining!: Promise<void>;
    await act(async () => { draining = staleDrain(original); void staleDrain(original); });
    expect(fixture.api.saveQueue).toHaveBeenCalledTimes(1);
    if (mode === 'stop') fixture.view.suspendQueue('fixture');
    await act(async () => {
      fixture.view.setDraft('Newer unsent draft');
      if (mode === 'question') fixture.view.setInteraction({ kind: 'question', prompt: 'Allow this command once?\npwd',
        decisionId: 'antigravity-decision:new', options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: false });
      if (mode === 'switch') fixture.view.setConversation({ ...original, id: 'another', messageQueue: [] });
    });
    await act(async () => { saved.resolve([]); await draining; });
    expect(fixture.api.sendMessage).not.toHaveBeenCalled();
    expect(fixture.api.saveQueue).toHaveBeenLastCalledWith('fixture', original.messageQueue);
    expect(fixture.view.conversation.id).toBe(mode === 'switch' ? 'another' : 'fixture');
    expect(fixture.view.draft).toBe('Newer unsent draft');
    if (mode === 'question') expect(fixture.view.interaction.decisionId).toBe('antigravity-decision:new');
    if (mode !== 'switch') expect(fixture.view.conversation.messageQueue).toEqual(original.messageQueue);
    await act(async () => staleDrain(original));
    expect(fixture.api.sendMessage).not.toHaveBeenCalled();
  } finally { await fixture.close(); }
});

test('mobile interrupted transcript pauses automatic draining and explicit Resume sends once without replay', async () => {
  const fixture = await mobileFixture(false, true);
  try {
    const staleDrain = fixture.view.drainNextQueuedMessage;
    await act(async () => staleDrain(fixture.view.conversation));
    expect(fixture.api.saveQueue).not.toHaveBeenCalled();
    await act(async () => { await Promise.all([staleDrain(fixture.view.conversation, true), staleDrain(fixture.view.conversation, true)]); });
    expect(fixture.api.sendMessage).toHaveBeenCalledTimes(1);
    expect(fixture.api.sendMessage.mock.calls[0][1].content).toBe('Queued follow-up');
    expect(fixture.view.draft).toBe('Unsent draft'); expect(fixture.api.sendInput).not.toHaveBeenCalled();
  } finally { await fixture.close(); }
});

test('desktop Stop precedes stale completion and delayed queue persistence; Resume retains the unsent draft', async () => {
  const fixture = await desktopFixture(), persisted = deferred<ReturnType<typeof response>>(), aborted = deferred<{ aborted: boolean }>();
  try {
    await fixture.store.send('fixture', 'Running interrupted work');
    fixture.api.fetch.mockClear();
    fixture.store.setInput('fixture', 'Unsent draft');
    fixture.api.fetch.mockImplementationOnce(() => persisted.promise);
    const saving = fixture.store.enqueue('fixture', 'Queued follow-up');
    fixture.api.abortConversation.mockReturnValueOnce(aborted.promise);
    const stopping = fixture.store.stopStream('fixture');
    expect(fixture.store.getState('fixture').queueSuspended).toBe(true);
    fixture.socket.dispatch({ type: 'done' });
    await jest.advanceTimersByTimeAsync(1);
    expect(fixture.messages()).toEqual([]);
    fixture.conversation.messageQueue = [{ content: 'Queued follow-up' }] as any;
    aborted.resolve({ aborted: true }); await stopping;
    persisted.resolve(response({})); await saving;
    expect(fixture.store.getState('fixture')).toMatchObject({ input: 'Unsent draft', queueSuspended: true,
      queue: [{ content: 'Queued follow-up' }] });
    fixture.store.resumeSuspendedQueue('fixture'); fixture.store.resumeSuspendedQueue('fixture');
    await jest.advanceTimersByTimeAsync(1);
    expect(fixture.messages()).toHaveLength(1);
    expect(fixture.messages()[0][1].body).toMatchObject({ content: 'Queued follow-up', backend: 'antigravity',
      cliProfileId: profile.id, model: selectedModel, effort: 'high' });
    expect(fixture.store.getState('fixture').input).toBe('Unsent draft');
    expect(fixture.store.getState('fixture').queue).toEqual([]);
  } finally { fixture.close(); }
});

test('desktop question arriving after Resume but before its scheduled send retains the queued draft', async () => {
  const fixture = await desktopFixture();
  try {
    fixture.store.setInput('fixture', 'Unsent draft'); await fixture.store.enqueue('fixture', 'Queued follow-up');
    fixture.store.resumeSuspendedQueue('fixture');
    fixture.socket.dispatch({ type: 'tool_activity', tool: 'AskUserQuestion', id: 'antigravity-question:new',
      decisionBound: true, isQuestion: true, questions: [{ question: 'Choose a color', options: [{ label: 'Blue' }, { label: 'Green' }], allowFreeform: false }] });
    await jest.advanceTimersByTimeAsync(1);
    expect(fixture.messages()).toEqual([]);
    expect(fixture.store.getState('fixture')).toMatchObject({ input: 'Unsent draft', queue: [{ content: 'Queued follow-up', inFlight: false }],
      pendingInteraction: { decisionId: 'antigravity-question:new', allowFreeform: false } });
  } finally { fixture.close(); }
});
