import { useRef, useState, type RefObject } from 'react';
import { updateSessionsAfterReset } from './appModel';
import type { AgentCockpitAPI } from './api';
import type { Conversation, Message, ResetSessionResponse, SessionHistoryItem } from './types';

export type SessionViewerState = { session: SessionHistoryItem; messages: Message[] };

type UseSessionHistoryOptions = {
  clientRef: RefObject<AgentCockpitAPI>;
  getActiveConversation: () => Conversation | null;
  onError: (error: unknown) => void;
};

export function useSessionHistory(options: UseSessionHistoryOptions) {
  const [sessionsVisible, setSessionsVisible] = useState(false);
  const [sessions, setSessions] = useState<SessionHistoryItem[]>([]);
  const [sessionViewer, setSessionViewer] = useState<SessionViewerState | null>(null);
  const requestGeneration = useRef(0);

  async function openSessions() {
    const conversation = options.getActiveConversation();
    if (!conversation) {
      return;
    }
    const generation = ++requestGeneration.current;
    try {
      const loaded = await options.clientRef.current.getSessions(conversation.id);
      if (requestGeneration.current !== generation || options.getActiveConversation()?.id !== conversation.id) return;
      setSessions(loaded);
      setSessionViewer(null);
      setSessionsVisible(true);
    } catch (error) {
      if (requestGeneration.current !== generation) return;
      options.onError(error);
    }
  }

  async function viewSession(session: SessionHistoryItem) {
    const conversation = options.getActiveConversation();
    if (!conversation) {
      return;
    }
    const generation = ++requestGeneration.current;
    try {
      let messages: Message[];
      if (session.isCurrent) {
        messages = conversation.messages;
      } else {
        const response = await options.clientRef.current.getSessionMessages(conversation.id, session.number);
        if (requestGeneration.current !== generation || options.getActiveConversation()?.id !== conversation.id) return;
        messages = response.messages || [];
      }
      setSessionViewer({ session, messages });
      setSessionsVisible(false);
    } catch (error) {
      if (requestGeneration.current !== generation) return;
      options.onError(error);
    }
  }

  function applySessionReset(response: ResetSessionResponse) {
    requestGeneration.current += 1;
    setSessions((current) => (
      current.length
        ? updateSessionsAfterReset(current, response)
        : current
    ));
    setSessionViewer(null);
  }

  function closeSessions() {
    requestGeneration.current += 1;
    setSessionsVisible(false);
  }

  function closeSessionSurfaces() {
    requestGeneration.current += 1;
    setSessionsVisible(false);
    setSessionViewer(null);
  }

  function backToSessions() {
    requestGeneration.current += 1;
    setSessionViewer(null);
    setSessionsVisible(true);
  }

  return {
    sessionsVisible,
    sessions,
    sessionViewer,
    openSessions,
    viewSession,
    applySessionReset,
    closeSessions,
    closeSessionSurfaces,
    backToSessions,
  };
}
