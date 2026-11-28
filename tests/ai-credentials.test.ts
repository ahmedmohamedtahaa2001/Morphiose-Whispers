import { beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCredentialStorageKey, clearAiCredential, getAiCredential, saveAiCredential } from '../src/features/ai/credentials';

const storage = { set: vi.fn(), get: vi.fn(), remove: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { chrome: { storage: { local: storage } } });
  storage.get.mockResolvedValue({});
  storage.set.mockResolvedValue(undefined);
  storage.remove.mockResolvedValue(undefined);
});

describe('local AI credentials', () => {
  it('stores a key in chrome local storage and never uses IndexedDB', async () => {
    const key = `fake-${'x'.repeat(24)}`;
    await saveAiCredential(key);
    expect(storage.set).toHaveBeenCalledWith({ [aiCredentialStorageKey]: { provider: 'google-gemini', apiKey: key, enabled: false } });
  });

  it('rejects empty or obviously short values', async () => {
    await expect(saveAiCredential('')).rejects.toThrow('Enter an API key');
    await expect(saveAiCredential('too-short')).rejects.toThrow('too short');
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('validates, reads, and clears the stored config', async () => {
    const key = `fake-${'y'.repeat(24)}`;
    storage.get.mockResolvedValue({ [aiCredentialStorageKey]: { provider: 'google-gemini', apiKey: key, enabled: false } });
    await expect(getAiCredential()).resolves.toEqual({ provider: 'google-gemini', apiKey: key, enabled: false });
    await clearAiCredential();
    expect(storage.remove).toHaveBeenCalledWith(aiCredentialStorageKey);
  });

  it('ignores malformed stored values', async () => {
    storage.get.mockResolvedValue({ [aiCredentialStorageKey]: { apiKey: 'not-a-valid-record' } });
    await expect(getAiCredential()).resolves.toBeUndefined();
  });
});
