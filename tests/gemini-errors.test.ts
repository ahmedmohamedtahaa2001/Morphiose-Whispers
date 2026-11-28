import { describe, expect, it, vi } from 'vitest';
import { saveAiCredential } from '../src/features/ai/credentials';
import { testGeminiConnection } from '../src/features/ai/gemini';

describe('Gemini error guidance', () => {
  it('explains that a 401 requires replacing the key', async () => {
    const storage = { set: vi.fn(), get: vi.fn(), remove: vi.fn() };
    storage.get.mockResolvedValue({});
    storage.set.mockImplementation(async (value: Record<string, unknown>) => { storage.get.mockResolvedValue(value); });
    Object.assign(globalThis, { chrome: { storage: { local: storage } } });
    await saveAiCredential(`fake-${'c'.repeat(24)}`);
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }));
    await expect(testGeminiConnection(fetchImpl)).rejects.toThrow('Create a new restricted Gemini key');
  });

  it('explains that a 429 is a project quota or rate limit', async () => {
    const storage = { set: vi.fn(), get: vi.fn(), remove: vi.fn() };
    storage.get.mockResolvedValue({ [ 'morphiose.ai.config' ]: { provider: 'google-gemini', apiKey: `fake-${'d'.repeat(24)}`, enabled: false } });
    Object.assign(globalThis, { chrome: { storage: { local: storage } } });
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}', { status: 429 }));
    await expect(testGeminiConnection(fetchImpl)).rejects.toThrow('quota or rate limit');
  });
});
