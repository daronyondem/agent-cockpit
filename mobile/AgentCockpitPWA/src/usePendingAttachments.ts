import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { applyConversationRuntimeSelection } from './appModel';
import type { AgentCockpitAPI } from './api';
import type { Conversation, EffortLevel, Message, PendingAttachment } from './types';

type UsePendingAttachmentsOptions = {
  activeConversation: Conversation | null;
  activeConversationRef: RefObject<Conversation | null>;
  clientRef: RefObject<AgentCockpitAPI>;
  selectedBackend: string | undefined;
  selectedCliProfileId: string | undefined;
  selectedModel: string | undefined;
  selectedEffort: EffortLevel | undefined;
  setActiveConversation: Dispatch<SetStateAction<Conversation | null>>;
  applyServerMessage: (conversationID: string, message: Message | null | undefined) => void;
  appendToDraft: (text: string) => void;
};

export function usePendingAttachments(options: UsePendingAttachmentsOptions) {
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const currentOptions = useRef(options); currentOptions.current = options;
  const currentAttachments = useRef(pendingAttachments); currentAttachments.current = pendingAttachments;
  const ocrJobs = useRef(new Map<string, symbol>());
  useEffect(() => {
    const jobs = ocrJobs.current;
    return () => {
      jobs.clear();
      for (const item of currentAttachments.current) item.xhr?.abort();
    };
  }, []);
  const hasUploadingAttachments = pendingAttachments.some((attachment) => attachment.status === 'uploading');

  function retireTransientAttachmentWork(opts: { preserveCompleted?: boolean } = {}): PendingAttachment[] {
    ocrJobs.current.clear();
    for (const item of currentAttachments.current) {
      item.xhr?.abort();
    }
    const retained = opts.preserveCompleted
      ? currentAttachments.current
        .filter((item) => item.status === 'done' && item.result)
        .map((item) => ({
          ...item,
          xhr: undefined,
          ocrStatus: item.ocrStatus === 'running' ? undefined : item.ocrStatus,
        }))
      : [];
    setPendingAttachments(retained);
    return retained;
  }

  async function handleAttachmentFiles(files: FileList | null) {
    const conversation = options.activeConversation;
    if (!conversation || !files?.length) {
      return;
    }
    const expectedConvId = conversation.id;
    const expectedSessionId = conversation.currentSessionId;
    const ownsConversation = () => options.activeConversationRef.current?.id === expectedConvId
      && options.activeConversationRef.current?.currentSessionId === expectedSessionId;

    for (const file of Array.from(files)) {
      const attachmentID = `${Date.now()}-${file.name}-${Math.random().toString(16).slice(2)}`;
      setPendingAttachments((current) => [...current, { id: attachmentID, fileName: file.name, status: 'uploading', progress: 0 }]);
      options.clientRef.current
        .uploadFile(expectedConvId, file, {
          onProgress: (progress) => {
            if (!ownsConversation()) return;
            setPendingAttachments((current) => current.map((item) => (item.id === attachmentID ? { ...item, progress } : item)));
          },
          onXhr: (xhr) => {
            if (!ownsConversation()) {
              xhr.abort();
              return;
            }
            setPendingAttachments((current) => current.map((item) => (item.id === attachmentID ? { ...item, xhr } : item)));
          },
        })
        .then((uploaded) => {
          if (!ownsConversation()) return;
          setPendingAttachments((current) =>
            current.map((item) => (item.id === attachmentID ? { ...item, status: 'done', progress: 100, result: uploaded, xhr: undefined } : item)),
          );
        })
        .catch((error: unknown) => {
          if (!ownsConversation()) return;
          const message = error instanceof Error ? error.message : 'Upload failed.';
          setPendingAttachments((current) =>
            current.map((item) => (item.id === attachmentID ? { ...item, status: 'error', error: message, xhr: undefined } : item)),
          );
        });
    }
    if (attachInputRef.current) {
      attachInputRef.current.value = '';
    }
  }

  async function removePendingAttachment(id: string) {
    ocrJobs.current.delete(id);
    const conversation = options.activeConversation;
    const attachment = pendingAttachments.find((item) => item.id === id);
    attachment?.xhr?.abort();
    setPendingAttachments((current) => current.filter((item) => item.id !== id));
    if (conversation && !attachment?.xhr && attachment?.result?.name) {
      await options.clientRef.current.deleteUpload(conversation.id, attachment.result.name).catch(() => undefined);
    }
  }

  async function ocrPendingAttachment(id: string) {
    const conversation = options.activeConversation;
    const attachment = pendingAttachments.find((item) => item.id === id);
    const path = attachment?.result?.path;
    if (!conversation || !attachment || !path || ocrJobs.current.has(id)) {
      return;
    }
    if (attachment.ocrMarkdown) {
      options.appendToDraft(attachment.ocrMarkdown);
      return;
    }
    const job = Symbol(); ocrJobs.current.set(id, job);
    const selectionMatches = () => {
      const latest = currentOptions.current;
      return latest.selectedCliProfileId === options.selectedCliProfileId
        && latest.selectedBackend === options.selectedBackend
        && latest.selectedModel === options.selectedModel
        && latest.selectedEffort === options.selectedEffort;
    };
    const ownsResult = () => ocrJobs.current.get(id) === job
      && options.activeConversationRef.current?.id === conversation.id
      && options.activeConversationRef.current?.currentSessionId === conversation.currentSessionId
      && currentAttachments.current.some(item => item.id === id)
      && selectionMatches();
    setPendingAttachments((current) =>
      current.map((item) => (item.id === id ? { ...item, ocrStatus: 'running', ocrError: undefined } : item)),
    );
    try {
      const ocrResponse = await options.clientRef.current.ocrAttachment(conversation.id, path, {
        backend: options.selectedBackend,
        cliProfileId: options.selectedCliProfileId,
        model: options.selectedModel,
        effort: options.selectedEffort,
      });
      if (!ownsResult()) {
        setPendingAttachments((current) =>
          current.map((item) => (item.id === id && item.ocrStatus === 'running' ? { ...item, ocrStatus: undefined } : item)),
        );
        return;
      }
      const markdown = ocrResponse.markdown || '';
      options.applyServerMessage(conversation.id, ocrResponse.recoveryMessage);
      setPendingAttachments((current) =>
        current.map((item) => (item.id === id ? { ...item, ocrStatus: 'done', ocrMarkdown: markdown } : item)),
      );
      options.setActiveConversation((current) => {
        if (!current || current.id !== conversation.id) return current;
        const next = applyConversationRuntimeSelection(current, {
          backend: options.selectedBackend,
          cliProfileId: options.selectedCliProfileId,
        });
        options.activeConversationRef.current = next;
        return next;
      });
      currentOptions.current.appendToDraft(markdown);
    } catch (error) {
      if (!ownsResult()) {
        setPendingAttachments((current) =>
          current.map((item) => (item.id === id && item.ocrStatus === 'running' ? { ...item, ocrStatus: undefined } : item)),
        );
        return;
      }
      const message = error instanceof Error ? error.message : 'OCR failed.';
      setPendingAttachments((current) =>
        current.map((item) => (item.id === id ? { ...item, ocrStatus: 'error', ocrError: message } : item)),
      );
    } finally {
      if (ocrJobs.current.get(id) === job) ocrJobs.current.delete(id);
    }
  }

  return {
    attachInputRef,
    pendingAttachments,
    setPendingAttachments,
    hasUploadingAttachments,
    handleAttachmentFiles,
    removePendingAttachment,
    ocrPendingAttachment,
    retireTransientAttachmentWork,
  };
}
