import { describe, expect, it } from 'vitest';
import { exportOpml, importOpml } from '../src/infra/storage/opml';

describe('OPML portability', () => {
  it('round-trips approved sources', () => { const xml = exportOpml([{ id: '1', type: 'rss', siteUrl: 'https://example.com', feedUrl: 'https://example.com/feed.xml', displayName: 'Example & News', enabled: true, priority: 0, topicIds: [], createdAt: 1 }]); expect(importOpml(xml)).toEqual([{ displayName: 'Example & News', feedUrl: 'https://example.com/feed.xml', siteUrl: 'https://example.com/', type: 'rss' }]); });
  it('rejects unsafe imported feed URLs', () => { expect(importOpml('<opml><body><outline text="bad" xmlUrl="javascript:alert(1)" /></body></opml>')).toEqual([]); });
});
