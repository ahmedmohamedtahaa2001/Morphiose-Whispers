import { describe, expect, it } from 'vitest';
import { matchTopics } from '../src/core/topics';
import { canonicalizeTag, suggestArticleTags, tagRelationship, tagsMatch } from '../src/features/tagging/keywords';

describe('article tag classification', () => {
  it('canonicalizes common publisher wording and classifies aliases', () => {
    expect(canonicalizeTag('Facebook advertising')).toBe('Meta Ads');
    expect(tagsMatch('Facebook Ads', 'Meta Ads')).toBe(true);
    expect(suggestArticleTags({ title: 'Facebook Ads creative testing for Shopify', excerpt: 'A guide to paid social campaigns.' })).toEqual(expect.arrayContaining(['Meta Ads', 'Shopify', 'Creative strategy']));
  });

  it('keeps linked concepts related without treating them as identical', () => {
    expect(tagRelationship('Meta Ads', 'Paid media')).toBe('related');
    expect(tagRelationship('Meta Ads', 'Meta Ads')).toBe('same');
    expect(tagRelationship('Meta Ads', 'React')).toBeUndefined();
  });

  it('matches short topic keywords as whole phrases instead of substrings', () => {
    const aiTopic = [{ id: 'ai', label: 'AI', includePhrases: ['ai'], excludePhrases: [] }];
    expect(matchTopics('Email automation trends', undefined, aiTopic, 'strict').included).toBe(false);
    expect(matchTopics('AI automation trends', undefined, aiTopic, 'strict').included).toBe(true);
  });
});
