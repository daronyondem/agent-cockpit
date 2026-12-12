import path from 'path';
import type { AttachmentMeta } from '../../types';
import { resolveConversationAttachments } from '../chat/attachments';

const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.m4a', '.webm', '.ogg']);

export function isCodexAudioUpload(attachment: AttachmentMeta): boolean {
  return AUDIO_EXTENSIONS.has(path.extname(attachment.name).toLowerCase());
}

export async function resolveCodexAudioInput(root: string | undefined, uploads: AttachmentMeta[]) {
  if (!root) throw new Error('Codex audio requires a conversation upload directory.');
  const files = await resolveConversationAttachments(root, uploads.map(({ name }) => ({ name })));
  return files.map(file => ({ type: 'localAudio' as const, path: file.path }));
}
