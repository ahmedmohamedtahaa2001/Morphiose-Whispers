import { normalizeText } from '../../core/topics';

type TagConcept = { label: string; aliases: string[]; weight: number; related?: string[] };

// Canonical concepts keep common subjects filterable across publisher wording.
// Arabic aliases use the same normalization as topic matching.
const concepts: TagConcept[] = [
  { label: 'Shopify', aliases: ['shopify', 'shopify plus', 'shopify markets'], weight: 5, related: ['E-commerce', 'Web development', 'Conversion optimization'] },
  { label: 'E-commerce', aliases: ['ecommerce', 'e commerce', 'online store', 'online shopping', 'التجارة الالكترونية', 'متجر الكتروني'], weight: 4, related: ['Shopify', 'Conversion optimization', 'Product research', 'Marketing'] },
  { label: 'Conversion optimization', aliases: ['cro', 'conversion rate optimization', 'conversion optimization', 'تحسين التحويل'], weight: 4, related: ['E-commerce', 'UX & design', 'Analytics', 'Email marketing'] },
  { label: 'Advertising', aliases: ['advertising', 'paid ads', 'ad campaign', 'ad campaigns', 'social ads', 'اعلانات'], weight: 3, related: ['Paid media', 'Creative strategy', 'Marketing', 'Performance marketing'] },
  { label: 'Meta Ads', aliases: ['meta ads', 'facebook ads', 'facebook advertising', 'instagram ads', 'instagram advertising', 'paid social', 'فيسبوك ادز', 'اعلانات فيسبوك'], weight: 5, related: ['Advertising', 'Paid media', 'Marketing', 'Performance marketing', 'Creative strategy'] },
  { label: 'Google Ads', aliases: ['google ads', 'google advertising', 'adwords', 'ppc', 'اعلانات جوجل'], weight: 5, related: ['Advertising', 'Paid media', 'Analytics', 'Performance marketing'] },
  { label: 'Paid media', aliases: ['paid media', 'paid advertising', 'media buying', 'اعلانات مموله'], weight: 3, related: ['Marketing', 'Media planning', 'Programmatic', 'Performance marketing'] },
  { label: 'Marketing', aliases: ['marketing', 'digital marketing', 'التسويق الرقمي', 'التسويق'], weight: 2, related: ['E-commerce', 'SEO', 'Paid media', 'Marketing automation', 'Email marketing'] },
  { label: 'SEO', aliases: ['seo', 'search engine optimization', 'تحسين محركات البحث'], weight: 4 },
  { label: 'AI', aliases: ['ai', 'artificial intelligence', 'generative ai', 'الذكاء الاصطناعي', 'ذكاء اصطناعي'], weight: 4, related: ['Prompt engineering', 'Automation', 'Machine learning', 'LLMs'] },
  { label: 'AI agents', aliases: ['ai agent', 'ai agents', 'agentic ai', 'autonomous agent'], weight: 5, related: ['AI', 'Automation', 'LLMs'] },
  { label: 'Prompt engineering', aliases: ['prompt engineering', 'prompt design', 'prompting'], weight: 4, related: ['AI', 'LLMs', 'Automation'] },
  { label: 'Automation', aliases: ['automation', 'workflow automation', 'الأتمتة'], weight: 3, related: ['AI', 'Marketing automation', 'Martech'] },
  { label: 'Marketing automation', aliases: ['marketing automation', 'automated marketing', 'تسويق آلي'], weight: 4, related: ['Automation', 'Martech', 'Email marketing', 'Marketing'] },
  { label: 'Martech', aliases: ['martech', 'marketing technology', 'marketing tech', 'martech stack', 'marketing technology stack'], weight: 4, related: ['Marketing automation', 'Analytics', 'Automation'] },
  { label: 'Business', aliases: ['business', 'business strategy', 'small business', 'entrepreneurship'], weight: 2, related: ['E-commerce', 'Marketing', 'Career advice'] },
  { label: 'Career advice', aliases: ['career advice', 'career development', 'career growth'], weight: 3, related: ['Job search', 'Freelancing'] },
  { label: 'Job search', aliases: ['job search', 'job hunting', 'job seeking', 'hiring advice'], weight: 3, related: ['Career advice', 'Freelancing'] },
  { label: 'Freelancing', aliases: ['freelancing', 'freelance', 'independent consultant'], weight: 3, related: ['Career advice', 'Job search', 'Business'] },
  { label: 'Product research', aliases: ['product research', 'product discovery', 'trending products'], weight: 3, related: ['E-commerce', 'Business', 'Marketing'] },
  { label: 'Machine learning', aliases: ['machine learning', 'deep learning', 'التعلم الآلي'], weight: 4 },
  { label: 'LLMs', aliases: ['llm', 'llms', 'large language model', 'large language models', 'language model'], weight: 4 },
  { label: 'React', aliases: ['react', 'reactjs', 'react js'], weight: 5, related: ['TypeScript', 'JavaScript', 'Web development'] },
  { label: 'JavaScript', aliases: ['javascript', 'js runtime', 'node js', 'nodejs'], weight: 4, related: ['TypeScript', 'Web development', 'React'] },
  { label: 'TypeScript', aliases: ['typescript', 'type script'], weight: 5, related: ['JavaScript', 'React', 'Web development'] },
  { label: 'CSS', aliases: ['css', 'cascading style sheets'], weight: 4 },
  { label: 'Web development', aliases: ['web development', 'frontend', 'front end', 'front end development', 'ecommerce web development', 'web developer'], weight: 3, related: ['Shopify', 'React', 'TypeScript', 'UX & design'] },
  { label: 'UX & design', aliases: ['ux', 'user experience', 'ui design', 'user interface', 'web design', 'تجربة المستخدم'], weight: 3, related: ['Conversion optimization', 'E-commerce', 'Web development'] },
  { label: 'Creative strategy', aliases: ['creative strategy', 'ad creative', 'advertising creative', 'creative testing'], weight: 3, related: ['Meta Ads', 'Marketing', 'Performance marketing'] },
  { label: 'Media planning', aliases: ['media planning', 'media plan'], weight: 3, related: ['Paid media', 'Programmatic', 'Marketing'] },
  { label: 'Programmatic', aliases: ['programmatic', 'programmatic advertising', 'programmatic media'], weight: 3, related: ['Media planning', 'Paid media', 'Marketing'] },
  { label: 'Performance marketing', aliases: ['performance marketing', 'growth marketing', 'performance advertising'], weight: 4, related: ['Meta Ads', 'Google Ads', 'Paid media', 'Marketing'] },
  { label: 'Analytics', aliases: ['analytics', 'attribution', 'ga4', 'google analytics', 'التحليلات'], weight: 3 },
  { label: 'Email marketing', aliases: ['email marketing', 'email campaign', 'newsletter marketing'], weight: 3 },
  { label: 'TikTok Ads', aliases: ['tiktok ads', 'tiktok advertising'], weight: 4 },
  // Core subjects of the digest library that the interest model could not learn before: "n8n" is
  // below the 4-letter keyword minimum, and none of these were concepts. Ambiguous bare words
  // ("liquid", "make", "notion") are deliberately not aliases.
  { label: 'n8n', aliases: ['n8n', 'n8n io', 'n8n workflow', 'n8n workflows'], weight: 5, related: ['Automation', 'No-code', 'AI agents'] },
  { label: 'Zapier & Make', aliases: ['zapier', 'make com', 'integromat'], weight: 4, related: ['Automation', 'n8n', 'No-code'] },
  { label: 'No-code', aliases: ['no code', 'nocode', 'low code', 'lowcode'], weight: 3, related: ['Automation', 'n8n'] },
  { label: 'Claude', aliases: ['claude', 'claude code', 'anthropic'], weight: 5, related: ['LLMs', 'AI', 'AI agents'] },
  { label: 'ChatGPT', aliases: ['chatgpt', 'openai', 'gpt 4', 'gpt 4o', 'gpt 5', 'gpt4', 'gpt5'], weight: 4, related: ['LLMs', 'AI'] },
  { label: 'Shopify themes', aliases: ['shopify liquid', 'liquid template', 'liquid templates', 'shopify theme', 'shopify themes', 'theme development', 'online store 2 0'], weight: 5, related: ['Shopify', 'Web development'] },
  { label: 'DTC brands', aliases: ['dtc', 'd2c', 'direct to consumer', 'dtc brand', 'dtc brands'], weight: 4, related: ['E-commerce', 'Marketing'] },
];

const stopWords = new Set(normalizeText(`a an and are as at be by for from in into is it its of on or our that the their this to with how what why when where who will can your you we they new using use used after before over under about more most less very than not all any each per via vs if but has have had was were been being do does did which while across`).split(' '));
const arabicStopWords = new Set(normalizeText('في من على إلى عن هذا هذه ذلك التي الذي مع بعد قبل كيف ما ماذا هو هي هم كان كانت يكون يتم كل بعض عند لدى').split(' '));
const excludedWords = new Set([...stopWords, ...arabicStopWords]);

function words(text: string): string[] {
  return normalizeText(text).split(' ').filter(Boolean);
}

function includesPhrase(text: string, phrase: string): boolean {
  const normalized = normalizeText(phrase);
  return normalized.length > 0 && ` ${text} `.includes(` ${normalized} `);
}

// Precomputed once: normalized label/alias -> concept, and each concept's normalized aliases.
let conceptIndex: Map<string, TagConcept> | undefined;
const normalizedAliases = new Map<TagConcept, string[]>();
function conceptLookup(): Map<string, TagConcept> {
  if (!conceptIndex) {
    conceptIndex = new Map();
    for (const concept of concepts) {
      normalizedAliases.set(concept, concept.aliases.map((alias) => normalizeText(alias)).filter(Boolean));
      for (const alias of [concept.label, ...concept.aliases]) { const key = normalizeText(alias); if (key && !conceptIndex.has(key)) conceptIndex.set(key, concept); }
    }
  }
  return conceptIndex;
}

function conceptForTag(tag: string): TagConcept | undefined {
  return conceptLookup().get(normalizeText(tag));
}

/** Curated concept tags only (no ad-hoc phrase extraction) — the cheap path for the interest model. */
export function conceptTags(input: { title: string; excerpt?: string; categories?: string[] }): string[] {
  const text = ` ${normalizeText(`${input.title} ${input.excerpt ?? ''}`)} `;
  conceptLookup();
  const found = concepts.filter((concept) => normalizedAliases.get(concept)!.some((alias) => text.includes(` ${alias} `))).map((concept) => concept.label);
  const fromCategories = (input.categories ?? []).map((category) => conceptForTag(category)?.label).filter((label): label is string => Boolean(label));
  return [...new Set([...fromCategories, ...found])];
}

/** True for curated concept tags (e.g. Shopify, SEO), false for ad-hoc title phrases. */
export function isConceptTag(tag: string): boolean { return Boolean(conceptForTag(tag.trim().replace(/^#/, ''))); }

export function normalizeTagKey(tag: string): string { return normalizeText(tag.replace(/^#/, '')); }

export function canonicalizeTag(tag: string): string {
  const clean = tag.trim().replace(/^#/, '');
  return conceptForTag(clean)?.label ?? clean.replace(/(^|\s)\p{L}/gu, (letter) => letter.toLocaleUpperCase());
}

export function tagsMatch(left: string, right: string): boolean {
  const leftKey = normalizeTagKey(canonicalizeTag(left));
  return Boolean(leftKey && leftKey === normalizeTagKey(canonicalizeTag(right)));
}

/** Returns whether two labels are the same concept or explicitly connected concepts. */
export function tagRelationship(left: string, right: string): 'same' | 'related' | undefined {
  const leftConcept = conceptForTag(left);
  const rightConcept = conceptForTag(right);
  if (tagsMatch(left, right)) return 'same';
  if (!leftConcept || !rightConcept) return undefined;
  const connected = leftConcept.related?.some((label) => tagsMatch(label, rightConcept.label))
    || rightConcept.related?.some((label) => tagsMatch(label, leftConcept.label));
  return connected ? 'related' : undefined;
}

/**
 * Suggests concise, explainable article tags. Known entities are normalized
 * across aliases; other phrases are ranked by title position and repetition in
 * the summary. Publisher categories remain first and are never discarded.
 */
export function suggestArticleTags(input: { title: string; excerpt?: string; categories?: string[] }, limit = 5): string[] {
  const title = normalizeText(input.title);
  const excerpt = normalizeText(input.excerpt ?? '');
  const fullText = `${title} ${excerpt}`.trim();
  const chosen: { label: string; score: number }[] = [];

  for (const concept of concepts) {
    const matches = concept.aliases.filter((alias) => includesPhrase(fullText, alias));
    if (matches.length) {
      const titleMatch = matches.some((alias) => includesPhrase(title, alias));
      chosen.push({ label: concept.label, score: concept.weight + 10 + (titleMatch ? 5 : 0) + Math.min(matches.length - 1, 2) });
    }
  }

  // Key phrases are extracted from the title first, then reinforced by the
  // excerpt. Word order and proximity stay intact; stopwords split phrases.
  const phraseScores = new Map<string, { score: number; firstIndex: number }>();
  const addPhrases = (text: string, multiplier: number, titleField: boolean) => {
    const tokens = words(text);
    for (let index = 0; index < tokens.length; index += 1) {
      for (let size = 1; size <= 3 && index + size <= tokens.length; size += 1) {
        const parts = tokens.slice(index, index + size);
        if (parts.some((token) => token.length < 2 || excludedWords.has(token))) break;
        const phrase = parts.join(' ');
        if (phrase.length < 3 || conceptLookup().has(phrase)) continue;
        const entry = phraseScores.get(phrase) ?? { score: 0, firstIndex: index };
        const positionBoost = titleField ? Math.max(0, 2 - index * 0.15) : 0;
        const lengthBoost = size > 1 ? 1 + (size - 1) * 0.65 : 0;
        entry.score += multiplier + positionBoost + lengthBoost;
        entry.firstIndex = Math.min(entry.firstIndex, index);
        phraseScores.set(phrase, entry);
      }
    }
  };
  addPhrases(input.title, 3, true);
  addPhrases(input.excerpt ?? '', 1, false);

  const titleWords = words(input.title);
  const excerptWords = words(input.excerpt ?? '');
  for (const [phrase, data] of phraseScores) {
    const size = phrase.split(' ').length;
    const titleCount = countPhrase(titleWords, phrase.split(' '));
    const excerptCount = countPhrase(excerptWords, phrase.split(' '));
    const score = data.score + titleCount * 2 + Math.min(excerptCount, 3) * 0.7;
    if (score >= 5 && (size > 1 || (titleCount > 0 && excerptCount > 0))) chosen.push({ label: phrase.replace(/(^|\s)\p{L}/gu, (letter) => letter.toLocaleUpperCase()), score: score + (size > 1 ? size * 0.5 : 0) });
  }

  const publisher = (input.categories ?? []).slice(0, 3).map((label) => canonicalizeTag(label)).filter(Boolean).map((label) => ({ label, score: 12 }));
  const result: string[] = [];
  const seen = new Set<string>();
  for (const { label } of [...publisher, ...chosen.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))]) {
    const canonical = canonicalizeTag(label);
    const key = normalizeTagKey(canonical);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(canonical);
    if (result.length >= Math.max(1, limit)) break;
  }
  return result;
}

/** A bounded ranking boost for tags supported by the headline or summary. */
export function keywordRelevance(titleText: string, excerptText: string | undefined, tags: string[]): number {
  const title = ` ${normalizeText(titleText)} `;
  const excerpt = ` ${normalizeText(excerptText ?? '')} `;
  const score = tags.reduce((total, tag) => {
    const phrase = normalizeText(tag);
    if (!phrase) return total;
    return total + (title.includes(` ${phrase} `) ? (phrase.includes(' ') ? 5 : 4) : excerpt.includes(` ${phrase} `) ? (phrase.includes(' ') ? 2 : 1) : 0);
  }, 0);
  return Math.min(15, score);
}

function countPhrase(tokens: string[], phrase: string[]): number {
  let count = 0;
  for (let index = 0; index <= tokens.length - phrase.length; index += 1) {
    if (phrase.every((token, offset) => tokens[index + offset] === token)) count += 1;
  }
  return count;
}
