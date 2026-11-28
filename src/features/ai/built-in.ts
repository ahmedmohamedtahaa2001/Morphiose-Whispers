type SummarizerAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
type BuiltInSummarizer = { summarize: (text: string) => Promise<string> };
type SummarizerOptions = { type?: 'tl;dr' | 'key-points'; outputLanguage?: string };
type SummarizerApi = { availability: (options?: SummarizerOptions) => Promise<SummarizerAvailability>; create: (options?: SummarizerOptions) => Promise<BuiltInSummarizer> };
// Chrome warns (and may refuse) without an explicit output language.
const SUMMARY_OPTIONS: SummarizerOptions = { type: 'tl;dr', outputLanguage: 'en' };

function getSummarizer(): SummarizerApi | undefined {
  const candidate = (globalThis as typeof globalThis & { Summarizer?: SummarizerApi }).Summarizer;
  return candidate;
}

export async function builtInSummarizerAvailability(): Promise<SummarizerAvailability> {
  const api = getSummarizer();
  if (!api) return 'unavailable';
  try { return await api.availability(SUMMARY_OPTIONS); } catch { return 'unavailable'; }
}

export async function summarizeOnDemand(text: string): Promise<string> {
  const api = getSummarizer();
  if (!api) throw new Error('Built-in local summarization is not available in this browser.');
  const availability = await api.availability(SUMMARY_OPTIONS);
  if (availability !== 'available') throw new Error(`Built-in summarization is ${availability}.`);
  const summarizer = await api.create(SUMMARY_OPTIONS);
  return summarizer.summarize(text);
}
