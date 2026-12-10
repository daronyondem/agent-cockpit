import { imageProbeReply } from '../scripts/probe-antigravity-images';

test('native image primitive requires pixel nonce and actual colored shapes, not generic success', () => {
  expect(() => imageProbeReply('PIXEL_RANDOM red circle blue square', 'PIXEL_RANDOM')).not.toThrow();
  for (const text of ['SUCCESS', 'red circle blue square', 'PIXEL_RANDOM red square', 'PIXEL_RANDOM blue circle']) {
    expect(() => imageProbeReply(text, 'PIXEL_RANDOM')).toThrow();
  }
});
