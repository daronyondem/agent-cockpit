import { useRef, useState } from 'react';
import { AgentAPIError } from './api';
import { downloadBlob, type FilePreviewState, type FileReference } from './appModel';

type UseFilePreviewOptions = {
  onError: (error: unknown) => void;
};

export function useFilePreview(options: UseFilePreviewOptions) {
  const [filePreview, setFilePreview] = useState<FilePreviewState | null>(null);
  const [filePreviewLoading, setFilePreviewLoading] = useState(false);
  const requestGeneration = useRef(0);

  async function openFileReference(reference: FileReference) {
    const generation = ++requestGeneration.current;
    setFilePreview({ title: reference.title, path: reference.path, downloadURL: reference.downloadURL, mimeType: reference.mimeType });
    setFilePreviewLoading(true);
    try {
      if (reference.isImage) {
        if (requestGeneration.current !== generation) return;
        setFilePreview({
          title: reference.title,
          path: reference.path,
          downloadURL: reference.downloadURL,
          imageURL: reference.downloadURL,
          mimeType: reference.mimeType,
        });
        return;
      }
      if (reference.fetchPreview) {
        const preview = await reference.fetchPreview();
        if (requestGeneration.current !== generation) return;
        setFilePreview({
          title: reference.title,
          path: preview.path || reference.path,
          downloadURL: reference.downloadURL,
          content: preview.content,
          language: preview.language,
          mimeType: preview.mimeType || reference.mimeType,
          truncated: preview.truncated,
        });
        return;
      }
      if (requestGeneration.current !== generation) return;
      setFilePreview({ title: reference.title, path: reference.path, downloadURL: reference.downloadURL, error: 'Preview unavailable.' });
    } catch (error) {
      if (requestGeneration.current !== generation) return;
      const message = error instanceof Error ? error.message : 'Preview failed.';
      setFilePreview({ title: reference.title, path: reference.path, downloadURL: reference.downloadURL, error: message });
    } finally {
      if (requestGeneration.current === generation) setFilePreviewLoading(false);
    }
  }

  async function shareFileReference(reference: FileReference) {
    try {
      const response = await fetch(reference.downloadURL, { credentials: 'same-origin' });
      if (!response.ok) {
        throw new AgentAPIError(`File download failed with HTTP ${response.status}.`, response.status);
      }
      const blob = await response.blob();
      const file = new File([blob], reference.title, { type: blob.type || reference.mimeType || 'application/octet-stream' });
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ title: reference.title, files: [file] });
        return;
      }
      downloadBlob(blob, reference.title);
    } catch (error) {
      options.onError(error);
    }
  }

  function copyFilePreview() {
    if (filePreview?.content) {
      void navigator.clipboard.writeText(filePreview.content);
    }
  }

  function closeFilePreview() {
    requestGeneration.current += 1;
    setFilePreviewLoading(false);
    setFilePreview(null);
  }

  return {
    filePreview,
    filePreviewLoading,
    openFileReference,
    shareFileReference,
    copyFilePreview,
    closeFilePreview,
  };
}
