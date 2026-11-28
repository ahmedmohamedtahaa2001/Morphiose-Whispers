export type TopicMode = 'strict' | 'source_only';

export interface TopicRule {
  id: string;
  label: string;
  includePhrases: string[];
  excludePhrases: string[];
  synonyms?: string[];
  enabled?: boolean;
}

export interface TopicMatch {
  matchedTopicIds: string[];
  matchedReasons: string[];
  included: boolean;
  excluded: boolean;
}

// normalizeText is pure and called for every alias/title on hot paths (tagging,
// ranking, search). A bounded memo turns repeat work into a Map lookup.
const NORMALIZE_CACHE_LIMIT = 20_000;
const normalizeCache = new Map<string, string>();
export function normalizeText(value: string): string {
  const cached = normalizeCache.get(value);
  if (cached !== undefined) return cached;
  const result = normalizeTextUncached(value);
  if (normalizeCache.size >= NORMALIZE_CACHE_LIMIT) normalizeCache.clear();
  normalizeCache.set(value, result);
  return result;
}

function normalizeTextUncached(value: string): string {
  const arabicDigits = (character: string): string => String.fromCharCode(character.charCodeAt(0) - 0x0660 + 0x30);
  const stem = (token: string): string => {
    if (/^[a-z]+$/i.test(token)) {
      if (token.endsWith('ibility') && token.length > 8) return `${token.slice(0, -7)}ion`;
      if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
      if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
      if (token.endsWith('ed') && token.length > 4) return token.slice(0, -2);
      if (token.endsWith('s') && token.length > 3) return token.slice(0, -1);
    }
    return token;
  };
  const normalized = value.normalize('NFKC').toLocaleLowerCase().replace(/[\u0660-\u0669]/g, arabicDigits).replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '').replace(/ـ/g, '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return normalized.split(' ').filter(Boolean).map(stem).join(' ');
}

function phraseMatches(text: string, phrase: string): boolean {
  const normalizedPhrase = normalizeText(phrase);
  return normalizedPhrase.length > 0 && ` ${text} `.includes(` ${normalizedPhrase} `);
}

export function matchTopics(title: string, excerpt: string | undefined, topics: TopicRule[], mode: TopicMode): TopicMatch {
  const text = normalizeText(`${title} ${excerpt ?? ''}`);
  const enabledTopics = topics.filter((topic) => topic.enabled !== false);
  const matchedTopicIds: string[] = [];
  const matchedReasons: string[] = [];
  let excluded = false;
  let included = false;

  for (const topic of enabledTopics) {
    const includeMatches = [...topic.includePhrases, ...(topic.synonyms ?? [])].filter((phrase) => phraseMatches(text, phrase));
    const excludeMatches = topic.excludePhrases.filter((phrase) => phraseMatches(text, phrase));
    if (excludeMatches.length > 0) {
      excluded = true;
      matchedReasons.push(`${topic.label}: excluded by “${excludeMatches[0]}”`);
    }
    if (includeMatches.length > 0) {
      included = true;
      matchedTopicIds.push(topic.id);
      matchedReasons.push(`${topic.label}: matched “${includeMatches[0]}”`);
    }
  }

  return { matchedTopicIds: [...new Set(matchedTopicIds)], matchedReasons, included, excluded: excluded || (mode === 'strict' && !included) };
}
