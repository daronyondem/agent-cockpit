/** @jest-environment jsdom */
import { loadFrontendModule } from './mobileModuleLoader';

test.each([false, true])('desktop OCR serializes invocation model/effort only when explicitly supplied (selected=%s)', async selected => {
  const fetch = jest.fn(async (url: string) => ({ ok: true, status: 200,
    json: async () => url.endsWith('/csrf-token') ? { csrfToken: 'fixture' } : { markdown: 'fixture OCR' } }));
  const { AgentApi } = loadFrontendModule('web/AgentCockpitWeb/src/api.js', {}, { window, fetch, CustomEvent, URLSearchParams, FormData });
  const options = { backend: 'antigravity', cliProfileId: 'native-profile',
    ...(selected ? { model: 'gemini-3.8-flash', effort: 'low' } : {}) };
  await expect(AgentApi.conv.ocrAttachment('conversation', '/fixture/image.png', options)).resolves.toEqual({ markdown: 'fixture OCR' });
  const request = fetch.mock.calls.find(([url]) => url.endsWith('/attachments/ocr')) as unknown as [string, { body: string }];
  expect(request[0]).toContain('/conversations/conversation/attachments/ocr');
  expect(JSON.parse(request[1].body)).toEqual({ path: '/fixture/image.png', ...options });
});
