export type NotionConfig = { token: string; databaseId: string };
const KEY = 'signal.notion.config';

export async function saveNotionConfig(config: NotionConfig): Promise<void> {
  if (!config.token.trim() || !config.databaseId.trim()) throw new Error('A Notion token and database ID are required.');
  if (!globalThis.chrome?.storage?.local) throw new Error('Chrome local storage is unavailable.');
  await chrome.storage.local.set({ [KEY]: { token: config.token.trim(), databaseId: config.databaseId.trim() } });
}

export async function getNotionConfig(): Promise<NotionConfig | undefined> {
  if (!globalThis.chrome?.storage?.local) return undefined;
  const result = await chrome.storage.local.get(KEY) as Record<string, unknown>;
  const value = result[KEY];
  return value && typeof value === 'object' && 'token' in value && 'databaseId' in value ? value as NotionConfig : undefined;
}

export async function clearNotionConfig(): Promise<void> { if (globalThis.chrome?.storage?.local) await chrome.storage.local.remove(KEY); }

export function credentialWarning(): string { return 'Stored on this device; visible to the device owner and privileged software. Disconnect it when you are finished.'; }
