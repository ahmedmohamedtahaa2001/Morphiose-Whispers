import { describe, expect, it } from 'vitest';
import { matchTopics, normalizeText } from '../src/core/topics';
import { validateSourceUrl } from '../src/core/source-url';

describe('source URL validation', () => {
  it('accepts public http(s) URLs and strips fragments', () => { const result = validateSourceUrl('https://example.com/feed#latest'); expect(result.ok).toBe(true); if (result.ok) expect(result.url.href).toBe('https://example.com/feed'); });
  it.each(['javascript:alert(1)', 'file:///tmp/feed.xml', 'https://user:pass@example.com/feed', 'http://127.0.0.1/feed'])('rejects unsafe URL %s', (value) => { expect(validateSourceUrl(value).ok).toBe(false); });
});

describe('topic policy', () => {
  it('normalizes punctuation and accents while exclusions win', () => { expect(normalizeText('É-commerce — Shopify')).toBe('é commerce shopify'); const result = matchTopics('Shopify Editions', 'New AI tools', [{ id: 'shopify', label: 'Shopify', includePhrases: ['shopify'], excludePhrases: ['editions'] }], 'strict'); expect(result.included).toBe(true); expect(result.excluded).toBe(true); });
  it('requires an include in strict mode and permits all approved-source items in source-only mode', () => { const topics = [{ id: 'ai', label: 'AI', includePhrases: ['artificial intelligence'], excludePhrases: [] }]; expect(matchTopics('Frontend release', undefined, topics, 'strict').excluded).toBe(true); expect(matchTopics('Frontend release', undefined, topics, 'source_only').excluded).toBe(false); });
  it('normalizes Arabic forms/digits and applies light English stemming plus synonyms', () => {
    expect(normalizeText('إعلاناتٌ ١٢٣')).toBe('اعلانات 123');
    expect(matchTopics('الإعلان عن checkout extensions', undefined, [{ id: 'mixed', label: 'Mixed', includePhrases: ['اعلان', 'checkout extensibility'], synonyms: ['ads'], excludePhrases: [] }], 'strict').included).toBe(true);
  });
});
