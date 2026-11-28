import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/infra/storage/db';
import { capturePage, canonicalCaptureUrl } from '../src/features/capture';
import { searchArticleIds } from '../src/features/search';
import { escapeOmniboxXml, omniboxSuggestions, omniboxTarget } from '../src/features/omnibox';
import { upsertArticle } from '../src/infra/storage/repositories';

describe('capture anywhere', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('rejects non-web pages and strips tracking params', async () => {
    expect(await capturePage({ url: 'chrome://settings' })).toMatchObject({ ok: false });
    expect(canonicalCaptureUrl('https://a.com/x?utm_source=t&id=1#frag')).toBe('https://a.com/x?id=1');
  });

  it('saves a page, marks it saved and makes it searchable', async () => {
    const result = await capturePage({ url: 'https://example.com/liquid-tricks', title: 'Liquid performance tricks', note: 'try this' });
    expect(result).toMatchObject({ ok: true, existed: false });
    const state = await db.articleStates.get('manual:https://example.com/liquid-tricks');
    expect(state).toMatchObject({ saved: true, note: 'try this' });
    expect([...await searchArticleIds('liquid')]).toContain('manual:https://example.com/liquid-tricks');
  });

  it('merges into an existing feed article and appends highlights instead of duplicating', async () => {
    await upsertArticle({ id: 'feed:https://news.dev/a', canonicalUrl: 'https://news.dev/a', title: 'Feed title', fetchedAt: 1, sourceIds: ['feed'], matchedTopicIds: [], matchedReasons: [], score: 10 });
    await capturePage({ url: 'https://news.dev/a?utm_medium=x', highlight: 'first   quote', via: 'context-selection' });
    const second = await capturePage({ url: 'https://news.dev/a', highlight: 'second quote', via: 'context-selection' });
    expect(second).toMatchObject({ ok: true, existed: true, articleId: 'feed:https://news.dev/a' });
    expect(await db.articles.count()).toBe(1);
    expect((await db.articles.get('feed:https://news.dev/a'))?.title).toBe('Feed title');
    expect((await db.articleStates.get('feed:https://news.dev/a'))?.note).toBe('> first quote\n\n> second quote');
  });
});

describe('omnibox', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('escapes untrusted titles', () => { expect(escapeOmniboxXml('<b>&"x\'')).toBe('&lt;b&gt;&amp;&quot;x&apos;'); });

  it('suggests local matches and hides hidden articles', async () => {
    await capturePage({ url: 'https://a.com/1', title: 'Checkout <extensibility> guide' });
    await capturePage({ url: 'https://a.com/2', title: 'Checkout hidden post' });
    await db.articleStates.update('manual:https://a.com/2', { state: 'hidden' });
    const suggestions = await omniboxSuggestions('checkout');
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({ content: 'https://a.com/1' });
    expect(suggestions[0]?.description).toContain('&lt;extensibility&gt;');
    expect(await omniboxSuggestions('c')).toEqual([]);
  });

  it('routes free text to the dashboard and URLs directly', () => {
    expect(omniboxTarget('shopify hydrogen', 'chrome-extension://id/newtab.html')).toBe('chrome-extension://id/newtab.html?q=shopify%20hydrogen');
    expect(omniboxTarget('https://a.com/1', 'x')).toBe('https://a.com/1');
  });
});
