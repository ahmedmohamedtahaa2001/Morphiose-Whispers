export type AiProvider = 'google-gemini';

export type AiCredentialConfig = {
  provider: AiProvider;
  apiKey: string;
  enabled: boolean;
};

const KEY = 'morphiose.ai.config';

function storageAvailable(): boolean {
  return Boolean(globalThis.chrome?.storage?.local);
}

export async function saveAiCredential(apiKey: string, enabled = false): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) throw new Error('Enter an API key before saving.');
  if (trimmed.length < 20) throw new Error('The API key looks too short.');
  if (!storageAvailable()) throw new Error('Chrome local storage is unavailable.');
  const config: AiCredentialConfig = { provider: 'google-gemini', apiKey: trimmed, enabled };
  await chrome.storage.local.set({ [KEY]: config });
}

export async function getAiCredential(): Promise<AiCredentialConfig | undefined> {
  if (!storageAvailable()) return undefined;
  const result = await chrome.storage.local.get(KEY) as Record<string, unknown>;
  const value = result[KEY];
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<AiCredentialConfig>;
  if (candidate.provider !== 'google-gemini' || typeof candidate.apiKey !== 'string' || typeof candidate.enabled !== 'boolean') return undefined;
  return candidate as AiCredentialConfig;
}

export async function clearAiCredential(): Promise<void> {
  if (storageAvailable()) await chrome.storage.local.remove(KEY);
}

export const aiCredentialStorageKey = KEY;
