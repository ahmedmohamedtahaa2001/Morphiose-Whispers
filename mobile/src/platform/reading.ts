/** Where the reader left off in each article (0–1 scroll ratio), so reopening resumes there. */
const KEY = 'morphiose.readpos';
const LIMIT = 400;
let cache: Record<string, { ratio: number; at: number }> | undefined;
let writeTimer: ReturnType<typeof setTimeout> | undefined;

async function all(): Promise<Record<string, { ratio: number; at: number }>> {
  if (!cache) cache = ((await chrome.storage.local.get(KEY))[KEY] as typeof cache) ?? {};
  return cache;
}

export async function getReadPosition(articleId: string): Promise<number> { return (await all())[articleId]?.ratio ?? 0; }
export async function getReadPositions(): Promise<Record<string, number>> { return Object.fromEntries(Object.entries(await all()).map(([id, entry]) => [id, entry.ratio])); }

export function setReadPosition(articleId: string, ratio: number): void {
  void all().then((positions) => {
    positions[articleId] = { ratio: Math.max(0, Math.min(1, ratio)), at: Date.now() };
    clearTimeout(writeTimer);
    writeTimer = setTimeout(() => {
      // Keep only the most recent entries so storage stays small.
      const kept = Object.entries(positions).sort((a, b) => b[1].at - a[1].at).slice(0, LIMIT);
      cache = Object.fromEntries(kept);
      void chrome.storage.local.set({ [KEY]: cache });
      window.dispatchEvent(new Event('morphiose-readpos-changed'));
    }, 800);
  });
}
