import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { isCodexAudioUpload, resolveCodexAudioInput } from '../src/services/backends/codexAttachments';

test('Codex audio resolves uploads only within the conversation directory', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-upload-scope-'));
  try {
    const root = path.join(dir, 'conversation');
    const audioPath = path.join(root, 'recording.WAV');
    const outsidePath = path.join(dir, 'outside.wav');
    await fs.mkdir(root);
    await fs.writeFile(audioPath, 'upload');
    await fs.writeFile(outsidePath, 'outside');
    const upload = { kind: 'file' as const, name: 'recording.WAV', path: outsidePath };

    expect(isCodexAudioUpload(upload)).toBe(true);
    expect(await resolveCodexAudioInput(root, [upload]))
      .toEqual([{ type: 'localAudio', path: await fs.realpath(audioPath) }]);
    await expect(resolveCodexAudioInput(root, [{ ...upload, name: '../outside.wav' }]))
      .rejects.toThrow('Attachment is outside this conversation or unavailable.');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
