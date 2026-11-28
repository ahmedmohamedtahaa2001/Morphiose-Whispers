import type { Source } from '../../infra/storage/types';

export type SourceHealth = 'never_fetched' | 'healthy' | 'stale' | 'error';

export function sourceHealth(source: Source, now = Date.now(), staleAfterMs = 26 * 60 * 60 * 1000): SourceHealth {
  if (source.lastError) return 'error';
  if (!source.lastSuccessAt) return 'never_fetched';
  return now - source.lastSuccessAt > staleAfterMs ? 'stale' : 'healthy';
}
