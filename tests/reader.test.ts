import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/infra/storage/db';
import { extractReadableContent } from '../src/features/reader/extract';

describe('on-demand reader extraction', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  it('extracts text as paragraphs without retaining feed HTML', async () => {
    const content = await extractReadableContent('<html><head><title>Story</title></head><body><article><h1>Readable story</h1><p>Hello from the article.</p><script>window.bad = true</script><img src="x" onerror="window.bad=true"></article></body></html>', 'https://example.com/story', 123);
    expect(content).toMatchObject({ title: 'Story', url: 'https://example.com/story', extractedAt: 123 });
    expect(content?.text).toContain('Hello from the article.');
    expect(content?.text).not.toContain('<script>');
    expect(content?.readingMinutes).toBe(1);
  });
});
