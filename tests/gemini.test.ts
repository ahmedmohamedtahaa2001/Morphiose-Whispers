import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveAiCredential } from '../src/features/ai/credentials';
import { requestGeminiPermission, summarizeWithGemini, testGeminiConnection } from '../src/features/ai/gemini';

const storage = { set: vi.fn(), get: vi.fn(), remove: vi.fn() };
const permissions = { request: vi.fn(), contains: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { chrome: { storage: { local: storage }, permissions } });
  storage.get.mockResolvedValue({});
  storage.set.mockImplementation(async (value: Record<string, unknown>) => { storage.get.mockResolvedValue(value); });
  permissions.contains.mockResolvedValue(true);
  permissions.request.mockResolvedValue(true);
});

function response(text: string): Response {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
}

describe('explicit Gemini provider', () => {
  it('sends an on-demand connection test through the bounded JSON client', async () => {
    const key = `fake-${'a'.repeat(24)}`;
    await saveAiCredential(key);
    const fetchImpl = vi.fn().mockResolvedValue(response('MORPHIOSE connection OK'));
    await expect(testGeminiConnection(fetchImpl)).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledOnce();
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(key);
    expect(JSON.stringify(init.body)).toContain('MORPHIOSE connection OK');
  });

  it('returns a summary only after an explicit request', async () => {
    await saveAiCredential(`fake-${'b'.repeat(24)}`);
    await expect(summarizeWithGemini('A local article body.', vi.fn().mockResolvedValue(response('AI-generated summary')))).resolves.toBe('AI-generated summary');
  });

  it('requests only the Gemini origin when permission is not already granted', async () => {
    permissions.contains.mockResolvedValue(false);
    await expect(requestGeminiPermission()).resolves.toBe(true);
    expect(permissions.request).toHaveBeenCalledWith({ origins: ['https://generativelanguage.googleapis.com/*'] });
  });
});
