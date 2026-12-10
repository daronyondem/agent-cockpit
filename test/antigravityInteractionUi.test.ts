/** @jest-environment jsdom */
import { act, createElement, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { checkBackendRoleEligibility } from '../src/contracts/backendCapabilities';
import { loadFrontendModule, loadMobileModule } from './mobileModuleLoader';

const dependencies = { react: require('react'), 'react/jsx-runtime': require('react/jsx-runtime') };
const backend = { id: 'antigravity', label: 'Google Antigravity', models: [], capabilities: {
  userQuestions: true, stdinInput: false, planMode: false, agents: false, goals: false,
  oneShot: { restrictedText: false, toolEnabled: false, sequential: false },
} };
const profile = { id: 'antigravity-local', harness: 'antigravity' };
const command = { prompt: 'Allow this command once?\npwd', options: [{ label: 'Allow' }, { label: 'Deny' }] };
const choice = { prompt: 'Choose a color', options: [{ label: 'Blue' }, { label: 'Green' }] };
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const response = (body: unknown) => ({ json: async () => body });
function button(container: HTMLElement, label: string) {
  const found = Array.from(container.querySelectorAll('button')).find(node => node.textContent === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

class FakeSocket {
  static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
  readyState = 0;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  constructor(_url: string) {}
  addEventListener(type: string, callback: () => void) {
    if (type === 'open') queueMicrotask(() => { this.readyState = FakeSocket.OPEN; callback(); });
  }
  dispatch(frame: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(frame) }); }
  close() { this.readyState = FakeSocket.CLOSED; }
}

async function desktopFixture() {
  const api = { chatWsUrl: () => 'ws://fixture/antigravity', fetch: jest.fn(),
    getActiveStreams: jest.fn().mockResolvedValue([]), markConversationUnread: jest.fn().mockResolvedValue({}) };
  const usage = { refresh: jest.fn() };
  const { StreamStore: store } = loadFrontendModule('web/AgentCockpitWeb/src/streamStore.js', {
    '../../../src/contracts/goals': require('../src/contracts/goals'), './api.js': { AgentApi: api },
    './planUsageStore.js': { PlanUsageStore: usage }, './kiroPlanUsageStore.js': { KiroPlanUsageStore: usage },
    './grokPlanUsageStore.js': { GrokPlanUsageStore: usage }, './codexPlanUsageStore.js': { CodexPlanUsageStore: usage },
    './copilotPlanUsageStore.js': { CopilotPlanUsageStore: usage },
    './goalState.js': require('../web/AgentCockpitWeb/src/goalState.js'),
    './stream/streamFrameReducer.ts': require('../web/AgentCockpitWeb/src/stream/streamFrameReducer'),
  }, { WebSocket: FakeSocket, setTimeout, clearTimeout, console: { log: jest.fn() }, window: undefined });
  await store.ensureWsOpen('fixture');
  const socket = store.getState('fixture').ws as FakeSocket;
  store.setComposerCliProfile('fixture', profile.id, profile.harness);
  api.fetch.mockResolvedValueOnce(response({ userMessage: { id: 'started', role: 'user', content: 'Start', backend: profile.harness } }));
  await store.send('fixture', 'Start');
  api.fetch.mockClear();
  const replies: Promise<void>[] = [];
  const respond = jest.fn((...args: unknown[]) => { const reply = store.respond(...args); replies.push(reply); return reply; });
  const { InteractionCard } = loadFrontendModule('web/AgentCockpitWeb/src/chat/chatStatusCards.jsx', {
    ...dependencies, '../../../../src/contracts/backendCapabilities': { checkBackendRoleEligibility },
    '../icons.jsx': { Ico: {} }, '../streamStore.js': { StreamStore: { respond } },
    './chatTime.js': {}, './messageContent.jsx': { renderMarkdown: (text: string) => text },
  });
  const container = document.createElement('div'), root = createRoot(container);
  function Harness() {
    const state = useSyncExternalStore((listener) => store.subscribe('fixture', listener), () => store.getState('fixture'));
    return createElement(InteractionCard, { convId: 'fixture', backend, interaction: state.pendingInteraction, respondPending: state.respondPending });
  }
  await act(async () => root.render(createElement(Harness)));
  const present = async (id: string, question = command, bound = true) => {
    await act(async () => socket.dispatch({ type: 'tool_activity', tool: 'AskUserQuestion', id, isQuestion: true,
      decisionBound: bound, questions: [{ question: question.prompt, options: question.options, allowFreeform: false }] }));
  };
  return { store, api, socket, container, present, respond, replies, close: async () => {
    await act(async () => root.unmount()); store.closeWs('fixture');
  } };
}

class APIError extends Error { status = 500; }
const { useSendPipeline } = loadMobileModule('useSendPipeline.ts', { react: dependencies.react,
  './api': { AgentAPIError: APIError }, './appModel': loadMobileModule('appModel.ts') });
const { InteractionCard: MobileCard } = loadMobileModule('interactionCard.tsx', { ...dependencies,
  '../../../src/contracts/backendCapabilities': { checkBackendRoleEligibility },
  './mobilePrimitives': loadMobileModule('mobilePrimitives.tsx', dependencies) });
async function mobileFixture(question = command) {
  const first = { kind: 'question', ...question, allowFreeform: false, decisionId: 'antigravity-decision:opaque:first' };
  const api = { sendInput: jest.fn(), sendMessage: jest.fn() }, onError = jest.fn();
  const container = document.createElement('div'), root = createRoot(container);
  let view: any;
  function Harness() {
    const [conversation, setConversation] = useState({ id: 'fixture', backend: backend.id, cliProfileId: profile.id, messages: [] });
    const [interaction, setInteraction] = useState<any>(first), [answer, setAnswer] = useState('');
    const [draft, setDraft] = useState('Separate follow-up');
    const activeRef = useRef(conversation); activeRef.current = conversation;
    const pipeline = useSendPipeline({ activeConversation: conversation, activeConversationRef: activeRef,
      clientRef: { current: api }, pendingInteraction: interaction, interactionAnswer: answer,
      setPendingInteraction: setInteraction, setInteractionAnswer: setAnswer, isStreaming: true, loading: false,
      draft, setDraft, pendingAttachments: [], setPendingAttachments: jest.fn(), onError,
      selectedBackendID: backend.id, selectedBackend: backend.id, selectedCliProfileId: profile.id,
    });
    view = { ...pipeline, interaction, setInteraction, answer, setAnswer, draft, setDraft, setConversation };
    return interaction ? createElement(MobileCard, { backend, interaction, answer, setAnswer,
      pending: pipeline.isResponding, onSubmit: pipeline.submitInteraction }) : null;
  }
  await act(async () => root.render(createElement(Harness)));
  return { get view() { return view; }, first, container, api, onError, close: async () => { await act(async () => root.unmount()); } };
}

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers({ doNotFake: ['queueMicrotask'] }); });
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

test.each([
  ['Allow', command], ['Deny', command], ['Blue', choice],
]) ('desktop %s immediately replies with the rendered opaque decision ID and excludes duplicate clicks', async (label, question) => {
  const fixture = await desktopFixture(), pending = deferred<ReturnType<typeof response>>();
  try {
    const id = 'antigravity-decision:opaque:rendered';
    await fixture.present(id, question);
    fixture.api.fetch.mockReturnValueOnce(pending.promise);
    expect(fixture.container.querySelector('input,textarea')).toBeNull();
    expect(fixture.container.textContent).not.toMatch(/Approve & run|Request changes|Send/);
    await act(async () => { button(fixture.container, label).click(); button(fixture.container, label).click(); });
    expect(fixture.respond).toHaveBeenCalledWith('fixture', label, id);
    expect(fixture.api.fetch).toHaveBeenCalledTimes(1);
    expect(fixture.api.fetch).toHaveBeenCalledWith('conversations/fixture/input', { method: 'POST',
      body: { text: label, streamActive: true, decisionId: id } });
    expect(Array.from(fixture.container.querySelectorAll('button')).every(node => node.disabled)).toBe(true);
  } finally {
    await act(async () => { pending.resolve(response({ mode: 'stdin' })); await Promise.all(fixture.replies); });
    await fixture.close();
  }
});

test.each(['success', 'error', 'message']) ('desktop delayed %s preserves a newer decision/draft and rejects an old generation', async mode => {
  const fixture = await desktopFixture(), pending = deferred<ReturnType<typeof response>>();
  try {
    await fixture.present('antigravity-decision:opaque:first');
    await act(async () => fixture.store.setInput('fixture', 'Original follow-up'));
    fixture.api.fetch.mockReturnValueOnce(pending.promise);
    let replying!: Promise<void>;
    await act(async () => { replying = fixture.store.respond('fixture', 'Allow', 'antigravity-decision:opaque:first');
      void fixture.store.respond('fixture', 'Deny', 'antigravity-decision:opaque:first'); });
    expect(fixture.api.fetch).toHaveBeenCalledTimes(1);
    await fixture.present('antigravity-decision:opaque:next', choice);
    await act(async () => fixture.store.setInput('fixture', 'Newer follow-up'));
    await act(async () => {
      if (mode === 'error') pending.reject(new Error('Old delivery failed'));
      else pending.resolve(response({ mode: mode === 'message' ? 'message' : 'stdin' }));
      await replying;
    });
    expect(fixture.store.getState('fixture')).toMatchObject({ pendingInteraction: { decisionId: 'antigravity-decision:opaque:next' },
      input: 'Newer follow-up', respondPending: false, streamError: null });
    await act(async () => fixture.store.respond('fixture', 'Allow', 'antigravity-decision:opaque:first'));
    expect(fixture.api.fetch).toHaveBeenCalledTimes(1);
    fixture.api.fetch.mockResolvedValueOnce(response({ mode: 'stdin' }));
    await act(async () => { button(fixture.container, 'Blue').click(); await Promise.all(fixture.replies); });
    expect(fixture.api.fetch.mock.calls[1][1].body).toMatchObject({ text: 'Blue', decisionId: 'antigravity-decision:opaque:next' });
    expect(fixture.store.getState('fixture').pendingInteraction).toBeNull();
    expect(fixture.store.getState('fixture').input).toBe('Newer follow-up');
  } finally { await fixture.close(); }
});

test('desktop completion is decision-bound, not inferred from an Antigravity ID prefix', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.present('opaque-bound-generation');
    await act(async () => fixture.socket.dispatch({ type: 'tool_outcomes', outcomes: [{ toolUseId: 'opaque-bound-generation' }] }));
    expect(fixture.store.getState('fixture').pendingInteraction).toBeNull();
    await fixture.present('antigravity-decision:unbound', command, false);
    await act(async () => fixture.socket.dispatch({ type: 'tool_outcomes', outcomes: [{ toolUseId: 'antigravity-decision:unbound' }] }));
    expect(fixture.store.getState('fixture').pendingInteraction.decisionId).toBe('antigravity-decision:unbound');
    await fixture.present('opaque-new-generation', choice);
    await act(async () => fixture.socket.dispatch({ type: 'tool_outcomes', outcomes: [{ toolUseId: 'opaque-bound-generation' }] }));
    expect(button(fixture.container, 'Blue').disabled).toBe(false);
  } finally { await fixture.close(); }
});

test.each(['Allow', 'Deny', 'Blue']) ('mobile %s immediately submits once without free text or plan controls', async label => {
  const fixture = await mobileFixture(label === 'Blue' ? choice : command), pending = deferred<{ mode: string }>();
  fixture.api.sendInput.mockReturnValueOnce(pending.promise);
  try {
    expect(fixture.container.querySelector('input,textarea')).toBeNull();
    expect(fixture.container.textContent).not.toMatch(/Approve & run|Request changes|Answer/);
    await act(async () => { button(fixture.container, label).click(); button(fixture.container, label).click(); });
    expect(fixture.api.sendInput).toHaveBeenCalledTimes(1);
    expect(fixture.api.sendInput).toHaveBeenCalledWith('fixture', label, true, { decisionId: fixture.first.decisionId });
    expect(Array.from(fixture.container.querySelectorAll('button')).every(node => node.disabled)).toBe(true);
    await act(async () => pending.resolve({ mode: 'stdin' }));
    expect(fixture.view.interaction).toBeNull();
    expect(fixture.view.draft).toBe('Separate follow-up');
    expect(fixture.api.sendMessage).not.toHaveBeenCalled();
  } finally { await fixture.close(); }
});

test.each(['success', 'error', 'message']) ('mobile delayed %s cannot clear newer choice/draft or use a stale captured callback', async mode => {
  const fixture = await mobileFixture(), pending = deferred<{ mode: string }>();
  fixture.api.sendInput.mockReturnValueOnce(pending.promise);
  try {
    const staleSubmit = fixture.view.submitInteraction;
    let replying!: Promise<void>;
    await act(async () => { replying = staleSubmit('Allow'); void staleSubmit('Deny'); });
    expect(fixture.api.sendInput).toHaveBeenCalledTimes(1);
    const next = { ...fixture.first, ...choice, decisionId: 'antigravity-question:opaque:next' };
    await act(async () => fixture.view.setInteraction(next));
    await act(async () => { fixture.view.setAnswer('Newer answer state'); fixture.view.setDraft('Newer follow-up'); });
    await act(async () => {
      if (mode === 'error') pending.reject(new Error('Old delivery failed'));
      else pending.resolve({ mode: mode === 'message' ? 'message' : 'stdin' });
      await replying;
    });
    expect(fixture.view.interaction).toBe(next); expect(fixture.view.answer).toBe('Newer answer state');
    expect(fixture.view.draft).toBe('Newer follow-up'); expect(fixture.view.isResponding).toBe(false);
    expect(fixture.onError).not.toHaveBeenCalled(); expect(fixture.api.sendMessage).not.toHaveBeenCalled();
    await act(async () => staleSubmit('Allow'));
    expect(fixture.api.sendInput).toHaveBeenCalledTimes(1);
    fixture.api.sendInput.mockResolvedValueOnce({ mode: 'stdin' });
    await act(async () => button(fixture.container, 'Blue').click());
    expect(fixture.api.sendInput).toHaveBeenLastCalledWith('fixture', 'Blue', true, { decisionId: next.decisionId });
    expect(fixture.view.interaction).toBeNull();
  } finally { await fixture.close(); }
});

test.each(['desktop', 'mobile']) ('%s refuses a stale unsupported Antigravity plan card', async client => {
  const respond = jest.fn(), container = document.createElement('div'), root = createRoot(container);
  const { InteractionCard: DesktopCard } = loadFrontendModule('web/AgentCockpitWeb/src/chat/chatStatusCards.jsx', {
    ...dependencies, '../../../../src/contracts/backendCapabilities': { checkBackendRoleEligibility }, '../icons.jsx': { Ico: {} },
    '../streamStore.js': { StreamStore: { respond } }, './chatTime.js': {}, './messageContent.jsx': { renderMarkdown: (text: string) => text },
  });
  try {
    expect(checkBackendRoleEligibility(backend, { role: 'planReply' }).ok).toBe(false);
    expect(checkBackendRoleEligibility(backend, { role: 'steering' }).ok).toBe(false);
    await act(async () => root.render(client === 'desktop'
      ? createElement(DesktopCard, { convId: 'fixture', backend, interaction: { type: 'planApproval', planContent: 'Unsupported plan', decisionId: 'opaque-plan' } })
      : createElement(MobileCard, { backend, interaction: { kind: 'plan', prompt: 'Unsupported plan' }, answer: '', setAnswer: jest.fn(), onSubmit: respond })));
    expect(container.querySelector('input,textarea')).toBeNull();
    expect(Array.from(container.querySelectorAll('button')).filter(node => /Approve|Reject|Request changes/.test(node.textContent || ''))).toEqual([]);
    expect(respond).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); }
});
