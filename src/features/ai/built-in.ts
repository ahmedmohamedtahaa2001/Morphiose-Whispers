type SummarizerAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
type BuiltInSummarizer = { summarize: (text: string) => Promise<string> };
type SummarizerApi = { availability: () => Promise<SummarizerAvailability>; create: (options?: { type?: 'tl;dr' | 'key-points' }) => Promise<BuiltInSummarizer> };

function getSummarizer(): SummarizerApi | undefined {
  const candidate = (globalThis as typeof globalThis & { Summarizer?: SummarizerApi }).Summarizer;
  return candidate;
}

export async function builtInSummarizerAvailability(): Promise<SummarizerAvailability> {
  const api = getSummarizer();
  if (!api) return 'unavailable';
  try { return await api.availability(); } catch { return 'unavailable'; }
}

export async function summarizeOnDemand(text: string): Promise<string> {
  const api = getSummarizer();
  if (!api) throw new Error('Built-in local summarization is not available in this browser.');
  const availability = await api.availability();
  if (availability !== 'available') throw new Error(`Built-in summarization is ${availability}.`);
  const summarizer = await api.create({ type: 'tl;dr' });
  return summarizer.summarize(text);
}
