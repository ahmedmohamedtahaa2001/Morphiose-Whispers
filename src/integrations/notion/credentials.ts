export type NotionConfig = { token: string; databaseId: string; /** Display name of the chosen database. */ databaseTitle?: string };
const KEY = 'signal.notion.config';

export async function saveNotionConfig(config: NotionConfig): Promise<void> {
  if (!config.token.trim() || !config.databaseId.trim()) throw new Error('A Notion token and database ID are required.');
  if (!globalThis.chrome?.storage?.local) throw new Error('Chrome local storage is unavailable.');
  await chrome.storage.local.set({ [KEY]: { token: config.token.trim(), databaseId: normalizeNotionId(config.databaseId), ...(config.databaseTitle ? { databaseTitle: config.databaseTitle } : {}) } });
}

export async function getNotionConfig(): Promise<NotionConfig | undefined> {
  if (!globalThis.chrome?.storage?.local) return undefined;
  const result = await chrome.storage.local.get(KEY) as Record<string, unknown>;
  const value = result[KEY];
  return value && typeof value === 'object' && 'token' in value && 'databaseId' in value ? value as NotionConfig : undefined;
}

export async function clearNotionConfig(): Promise<void> { if (globalThis.chrome?.storage?.local) await chrome.storage.local.remove(KEY); }

/** Accepts a bare id, a dashed UUID, or a pasted Notion database URL. */
export function normalizeNotionId(value: string): string {
  const compact = value.trim().match(/([0-9a-f]{32})(?:[?#].*)?$/i)?.[1] ?? value.trim().replace(/-/g, '').match(/[0-9a-f]{32}/i)?.[0];
  return compact ?? value.trim();
}

export function credentialWarning(): string { return 'Stored on this device; visible to the device owner and privileged software. Disconnect it when you are finished.'; }

/** What the user put in the secret field: a usable secret, a database link pasted by mistake, or nothing usable. */
export function classifyNotionInput(value: string): 'secret' | 'database-link' | 'empty' | 'invalid' {
  const text = value.trim();
  if (!text) return 'empty';
  if (/^(ntn_|secret_)[A-Za-z0-9_-]{20,}$/.test(text)) return 'secret';
  if (/notion\.(so|site)\//i.test(text) || /^[0-9a-f]{32}$/i.test(text.replace(/-/g, ''))) return 'database-link';
  return 'invalid';
}
