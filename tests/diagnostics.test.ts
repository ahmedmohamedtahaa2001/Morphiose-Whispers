import { describe, expect, it } from 'vitest';
import { sourceHealth } from '../src/features/sources/diagnostics';

const source = { id: 's', type: 'rss' as const, siteUrl: 'https://example.com/', feedUrl: 'https://example.com/feed', displayName: 'Example', enabled: true, priority: 0, topicIds: [], createdAt: 1 };
describe('source diagnostics', () => { it('distinguishes never fetched, healthy, stale, and errors', () => { expect(sourceHealth(source)).toBe('never_fetched'); expect(sourceHealth({ ...source, lastSuccessAt: 100 }, 1000, 1000)).toBe('healthy'); expect(sourceHealth({ ...source, lastSuccessAt: 1 }, 2000, 1000)).toBe('stale'); expect(sourceHealth({ ...source, lastError: 'offline' })).toBe('error'); }); });
