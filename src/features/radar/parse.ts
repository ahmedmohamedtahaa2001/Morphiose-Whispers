/**
 * Pure, language-aware parsers for the commercial facts printed on Chinese
 * B2B / wholesale listing cards (English and Simplified Chinese).
 * Every parser returns `undefined` when the fact is absent — never a guess —
 * so the scorer can tell "unknown" apart from "zero".
 */

export type Currency = 'USD' | 'CNY';
export type PriceRange = { min: number; max: number; currency: Currency };

const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const toNumber = (value: string): number => Number(value.replace(/,/g, ''));

/** Chinese magnitude suffixes: 1.2万 = 12,000. Also handles "10k+" / "1.5w+". */
function scaled(value: string, suffix?: string): number {
  const base = toNumber(value);
  if (!suffix) return base;
  if (/万|w/i.test(suffix)) return base * 10_000;
  if (/千|k/i.test(suffix)) return base * 1_000;
  if (/亿/.test(suffix)) return base * 100_000_000;
  return base;
}

const USD_MARK = String.raw`(?:US\s?\$|USD\s?|\$)`;
const CNY_MARK = String.raw`(?:¥|￥|RMB\s?|CNY\s?)`;
const RANGE = String.raw`(${NUM})(?:\s*[-~–—至]\s*(?:${USD_MARK}|${CNY_MARK})?\s*(${NUM}))?`;

/** First price (or price range) on the card. Prefers explicit currency markers. */
export function parsePrice(text: string, fallback: Currency = 'USD'): PriceRange | undefined {
  const clean = text.replace(/\s+/g, ' ');
  const patterns: Array<[RegExp, Currency]> = [
    [new RegExp(`${USD_MARK}\\s*${RANGE}`, 'i'), 'USD'],
    [new RegExp(`${CNY_MARK}\\s*${RANGE}`, 'i'), 'CNY'],
    [new RegExp(`${RANGE}\\s*(?:元|块)`), 'CNY'],
    [new RegExp(`${RANGE}\\s*(?:USD|US\\$)`, 'i'), 'USD'],
    // Bare "价格: 12.5" / "Price: 3.20" labels.
    [new RegExp(`(?:价格|批发价|拿货价|Price)\\s*[:：]?\\s*${RANGE}`, 'i'), fallback],
  ];
  for (const [pattern, currency] of patterns) {
    const match = clean.match(pattern);
    if (!match?.[1]) continue;
    const min = toNumber(match[1]);
    const max = match[2] ? toNumber(match[2]) : min;
    if (!Number.isFinite(min) || min <= 0 || min > 1_000_000) continue;
    return { min: Math.min(min, max), max: Math.max(min, max), currency };
  }
  return undefined;
}

/** Minimum order quantity in units. */
export function parseMoq(text: string): number | undefined {
  const clean = text.replace(/\s+/g, ' ');
  const units = String.raw`(?:Pieces?|pcs?|Pairs?|Sets?|Units?|Bags?|Boxes?|Dozens?|Meters?|Rolls?|Packs?|Cartons?)`;
  const patterns = [
    new RegExp(`(?:MOQ|Min\\.?\\s*(?:order|qty)|Minimum\\s*order(?:\\s*quantity)?)\\s*[:：]\\s*(${NUM})`, 'i'),
    new RegExp(`(${NUM})\\s*${units}\\s*\\(\\s*(?:MOQ|Min\\.?\\s*Order)\\s*\\)`, 'i'),
    new RegExp(`(${NUM})\\s*${units}\\s*(?:MOQ|min\\.?\\s*order)`, 'i'),
    new RegExp(`(${NUM})\\s*(?:件|个|双|套|条|只|包|盒|箱)?\\s*起(?:批|订|售)`),
    new RegExp(`(?:起批量|起订量|起批)\\s*[:：]?\\s*(${NUM})`),
  ];
  for (const pattern of patterns) {
    const match = clean.match(pattern);
    if (match?.[1]) {
      const value = toNumber(match[1]);
      // Repdigit placeholders such as 88888888 or 99999 mean "ask the seller", not a real MOQ.
      if (Number.isFinite(value) && value > 0 && value <= 1_000_000 && !/^(\d)\1{4,}$/.test(String(value))) return value;
      return undefined;
    }
  }
  return undefined;
}

/** Units sold / orders / transactions — the strongest demand fact a card can carry. */
export function parseSales(text: string): number | undefined {
  const clean = text.replace(/\s+/g, ' ');
  const patterns = [
    new RegExp(`(${NUM})\\s*([kKwW万千]?)\\+?\\s*(?:pieces |units |pcs )?(?:sold|orders?|transactions?|buyers?)\\b`, 'i'),
    // "Min. Order: 10" is an MOQ, not a sales count; "is_rushorder:1" is a flag.
    new RegExp(`(?:(?<![a-z_.]\\s?)(?<!min\\.?\\s?)\\b(?:sold|orders)\\b|已售|销量|成交|月销|已拿货)\\s*[:：]?\\s*(${NUM})\\s*([kKwW万千亿]?)`, 'i'),
    new RegExp(`(${NUM})\\s*([万千亿]?)\\+?\\s*(?:人付款|笔成交|件已售|人已买|人拿货|次拿货)`),
  ];
  for (const pattern of patterns) {
    const match = clean.match(pattern);
    if (match?.[1]) {
      const value = scaled(match[1], match[2]);
      if (Number.isFinite(value) && value >= 0 && value < 1e9) return Math.round(value);
    }
  }
  return undefined;
}

/** Star rating normalised to 0..5. */
export function parseRating(text: string): number | undefined {
  const clean = text.replace(/\s+/g, ' ');
  const match = clean.match(/(\d(?:\.\d)?)\s*(?:\/\s*5(?:\.0)?|out of 5|stars?|★)/i) ?? clean.match(/(?:rating|评分)\s*[:：]?\s*(\d(?:\.\d)?)/i);
  if (!match?.[1]) return undefined;
  const value = Number(match[1]);
  return value > 0 && value <= 5 ? value : undefined;
}

export function parseReviews(text: string): number | undefined {
  const match = text.replace(/\s+/g, ' ').match(new RegExp(`(${NUM})\\s*([kK万]?)\\+?\\s*(?:reviews?|ratings?|feedbacks?|评价|条评论)`, 'i'));
  return match?.[1] ? Math.round(scaled(match[1], match[2])) : undefined;
}

/** Supplier age in years ("8 yrs", "8YRS", "8年"). Older suppliers = steadier supply. */
export function parseSupplierYears(text: string): number | undefined {
  const clean = text.replace(/\s+/g, ' ');
  // Go2 prints membership age in days: "注册时间：3105天".
  const days = clean.match(/(?:注册时间|入驻|开店)\s*[:：]?\s*(\d{2,5})\s*天/);
  if (days?.[1]) { const years = Math.round((Number(days[1]) / 365) * 10) / 10; return years > 0 && years < 60 ? years : undefined; }
  const match = clean.match(/(\d{1,2})\s*(?:yrs?|years?)\b/i) ?? clean.match(/(\d{1,2})\s*年(?:老店|诚信|会员)?/);
  if (!match?.[1]) return undefined;
  const value = Number(match[1]);
  return value > 0 && value < 60 ? value : undefined;
}

export function hasSampleOffer(text: string): boolean {
  return /\b(?:sample(?:s)? available|free sample|sample order|is_sample:1)\b|支持拿样|可拿样|免费拿样|一件代发|dropshipping/i.test(text);
}

export function hasDropshipOffer(text: string): boolean {
  return /一件代发|dropship(?:ping)?|drop shipping|1 piece|ships from 1/i.test(text);
}

export function isVerifiedSupplier(text: string): boolean {
  return /verified|audited supplier|gold supplier|trade assurance|secured trading|诚信通|实力商家|认证/i.test(text);
}
