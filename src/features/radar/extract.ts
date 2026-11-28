import { hasDropshipOffer, hasSampleOffer, isVerifiedSupplier, parseMoq, parsePrice, parseRating, parseReviews, parseSales, parseSupplierYears, type Currency, type PriceRange } from './parse';

/** One product card as printed on a search-results page, before normalisation. */
export type RawListing = {
  title: string;
  url: string;
  imageUrl?: string;
  price?: PriceRange;
  moq?: number;
  sales?: number;
  rating?: number;
  reviews?: number;
  supplierName?: string;
  supplierYears?: number;
  verified: boolean;
  sample: boolean;
  /** The store hides the price until you log in. */
  priceHidden?: boolean;
  dropship: boolean;
  /** 1-based position on the results page; search rank is itself a popularity signal. */
  position: number;
};

export type ExtractHints = {
  /** CSS selector that matches exactly one product card. Skips the structural search when it hits. */
  cardSelector?: string;
  titleSelector?: string;
  supplierSelector?: string;
  /** Currency assumed for bare numbers. */
  currency?: Currency;
  /** Product URLs must match this, which filters out category and ad links. */
  productUrlPattern?: RegExp;
};

const MAX_CARD_TEXT = 3_200;
const MAX_CLIMB = 8;
const PRICE_HINT = /(?:US\s?\$|\$|¥|￥|RMB|CNY|价格|批发价|拿货价|Price)\s*:?\s*\d|\d\s*(?:元|USD)|登录看价|登录查看价格|会员可见|Log ?in (?:to|for) (?:see |view )?price|Sign in (?:to|for) (?:see |view )?price/i;
/** "Log in to see price": the card is a real product, the price is just gated. */
const PRICE_HIDDEN = /登录看价|登录查看价格|会员可见|Log ?in (?:to|for) (?:see |view )?price|Sign in (?:to|for) (?:see |view )?price/i;
/** Paths that usually point at one product, and ones that never do (search, shop home, inquiry). */
const PRODUCT_URL = /\/(?:item|items|product|products|detail|offer|goods|p|prod|wholesale\/product)[/-]|[/_-]\d{6,}(?:\.html?)?(?:$|[?#])|\/product-detail\//i;
const NOT_PRODUCT_URL = /search|similar|sendinquiry|inquiry|login|register|\/shop\/\d+\.htm|\/hu\/|company|javascript:/i;
const PRICE_HINT_GLOBAL = new RegExp(PRICE_HINT.source, 'gi');
const ICON_IMAGE = /icon|logo|badge|star-|flag|avatar|vip|sprite|preview_\d+|jzicon|placeholder|loading|blank|1x1|\.svg(?:$|\?)|\.gif(?:$|\?)/i;

function imageSource(img: Element, base: string): string | undefined {
  const raw = img.getAttribute('data-src') ?? img.getAttribute('data-url') ?? img.getAttribute('data-original') ?? img.getAttribute('data-lazy-src') ?? img.getAttribute('data-ks-lazyload') ?? img.getAttribute('lazy-src') ?? img.getAttribute('src') ?? img.getAttribute('srcset')?.split(/\s+/)[0];
  if (!raw || raw.startsWith('data:') || /blank|placeholder|loading|spacer|1x1/i.test(raw)) return undefined;
  return absolute(raw, base);
}

function isTinyImage(img: Element): boolean {
  const width = Number(img.getAttribute('width')); const height = Number(img.getAttribute('height'));
  return (width > 0 && width <= 48) || (height > 0 && height <= 48);
}

/** The product photo: not an icon, badge or lazy-load placeholder; prefer one inside the product link. */
function productImage(card: Element, base: string, productUrl: string): string | undefined {
  const images = [...card.querySelectorAll('img')].filter((img) => !isTinyImage(img)).flatMap((img) => { const src = imageSource(img, base); return src && !ICON_IMAGE.test(src) ? [{ img, src }] : []; });
  const linked = images.find((entry) => { const href = entry.img.closest('a[href]')?.getAttribute('href'); return href ? absolute(href, base) === productUrl : false; });
  return (linked ?? images[0])?.src;
}

function absolute(href: string, base: string): string | undefined {
  try {
    const url = new URL(href.startsWith('//') ? `https:${href}` : href, base);
    return /^https?:$/.test(url.protocol) ? url.href : undefined;
  } catch { return undefined; }
}

/**
 * Visible text with a space at every element boundary. `textContent` glues
 * siblings together ("¥12.00" + "100人付款" → "12.00100"), which corrupts prices.
 */
function textOf(element: Element): string {
  const parts: string[] = [];
  const walker = element.ownerDocument.createTreeWalker(element, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement?.tagName;
    if (parent !== 'SCRIPT' && parent !== 'STYLE' && node.nodeValue) parts.push(node.nodeValue);
  }
  // Re-join split decimals such as "350<font>.00</font>".
  return parts.join(' ').replace(/\s+/g, ' ').replace(/(\d) \.(\d)/g, '$1.$2').trim();
}

/** Structural signature: tag plus classes with digits and state classes removed, so `item-3 active` and `item-7` group together. */
function signature(element: Element): string {
  const classes = [...element.classList].map((name) => name.replace(/\d+/g, '')).filter((name) => name && !/^(?:active|hover|on|cur|current|first|last|odd|even|selected|j-|js-)/i.test(name)).sort();
  return `${element.parentElement?.tagName ?? ''}>${element.tagName}.${classes.join('.')}`;
}

/** Distinct price blocks in a subtree. A range like "US$1.20-2.00" counts once. */
function priceCount(text: string): number { return text.match(PRICE_HINT_GLOBAL)?.length ?? 0; }

/**
 * Largest ancestor of `img` that still describes a single product: it carries a
 * link and a price, and climbing one more level would pull in a second product's
 * price (that level is a row or the grid itself).
 */
function cardFor(img: Element): Element | undefined {
  let best: Element | undefined;
  let node: Element | null = img.parentElement;
  for (let depth = 0; node && node.tagName !== 'BODY' && depth < MAX_CLIMB; depth += 1, node = node.parentElement) {
    const text = textOf(node);
    if (text.length > MAX_CARD_TEXT) break;
    const prices = priceCount(text);
    if (prices > 2 || (best && prices > priceCount(textOf(best)))) break;
    if (prices >= 1 && node.querySelector('a[href]')) best = node;
  }
  return best;
}

/**
 * Finds the product grid without knowing the site's markup: collect every
 * image-plus-price block, group the blocks by structural signature, and keep
 * the dominant repeated group(s). Grids are repetition; sidebars and banners are not.
 */
export function findProductCards(doc: Document, hints: ExtractHints = {}): Element[] {
  if (hints.cardSelector) {
    const direct = [...doc.querySelectorAll(hints.cardSelector)].filter((card) => card.querySelector('a[href]'));
    if (direct.length >= 2) return direct;
  }
  const cards = new Set<Element>();
  for (const img of doc.querySelectorAll('img')) {
    const card = cardFor(img);
    if (card) cards.add(card);
  }
  // Images inside the same product climb to the same card; drop any card nested in another one.
  const leaves = [...cards].filter((card) => ![...cards].some((other) => other !== card && other.contains(card)));
  const groups = new Map<string, Element[]>();
  for (const card of leaves) {
    const key = signature(card);
    groups.set(key, [...(groups.get(key) ?? []), card]);
  }
  const ranked = [...groups.values()].filter((group) => group.length >= 3).sort((a, b) => b.length - a.length);
  const largest = ranked[0]?.length ?? 0;
  if (!largest) return leaves.length <= 2 ? leaves : [];
  // Some sites alternate two card templates (e.g. ad and organic); keep every group that is comparably large.
  const kept = new Set(ranked.filter((group) => group.length >= Math.max(3, largest * 0.35)).flat());
  return leaves.filter((card) => kept.has(card));
}

function bestTitle(card: Element, hints: ExtractHints): string {
  const hinted = hints.titleSelector ? card.querySelector(hints.titleSelector) : null;
  if (hinted) return hinted.getAttribute('title')?.trim() || textOf(hinted);
  const candidates: string[] = [];
  for (const anchor of card.querySelectorAll('a[href]')) {
    const title = anchor.getAttribute('title')?.trim();
    if (title) candidates.push(title);
    const text = textOf(anchor);
    if (text && !PRICE_HINT.test(text)) candidates.push(text);
  }
  for (const heading of card.querySelectorAll('h1,h2,h3,h4,[class*="title" i],[class*="subject" i],[class*="goodsname" i],[class*="product-name" i],[class*="proname" i]')) candidates.push(heading.getAttribute('title')?.trim() || textOf(heading));
  for (const img of card.querySelectorAll('img[alt]')) candidates.push(img.getAttribute('alt')?.trim() ?? '');
  // Last resort: descriptive leaf text (Go2 puts the product name in a plain div). SKU-like codes ("冬青&SDQ533") lose to words.
  if (!candidates.some((value) => value.trim().length >= 4)) {
    const leaves = [...card.querySelectorAll('div,p,span,em,strong')].filter((node) => node.children.length === 0).map((node) => textOf(node)).filter((value) => value.length >= 4 && value.length <= 160 && !PRICE_HINT.test(value) && !/[:：]$/.test(value));
    const sku = (value: string) => /&|#|\b[A-Z]{1,4}-?\d{2,}/.test(value) ? 100 : 0;
    const best = leaves.sort((a, b) => (b.length - sku(b)) - (a.length - sku(a)))[0];
    if (best) candidates.push(best);
  }
  // Longest plausible line wins; product titles are long, button labels are short.
  return candidates.map((value) => value.replace(/\s+/g, ' ').trim()).filter((value) => value.length >= 4 && value.length <= 300 && !/^(?:contact|inquire|chat|add to|询价|联系|收藏|立即|登录看价)/i.test(value) && !/^[A-Za-z]+(?:[_-][A-Za-z0-9]+|[a-z][A-Z][A-Za-z0-9]*)+$/.test(value)).sort((a, b) => b.length - a.length)[0] ?? '';
}

function bestUrl(card: Element, base: string, hints: ExtractHints, title: string): string | undefined {
  const anchors = [...card.querySelectorAll('a[href]')];
  const resolved = anchors.map((anchor) => ({ anchor, url: absolute(anchor.getAttribute('href') ?? '', base) })).filter((entry): entry is { anchor: Element; url: string } => Boolean(entry.url) && !/^javascript:|#$/.test(entry.anchor.getAttribute('href') ?? ''));
  const pattern = hints.productUrlPattern ?? PRODUCT_URL;
  const productLike = resolved.filter((entry) => pattern.test(entry.url) && !NOT_PRODUCT_URL.test(entry.url));
  const pool = productLike.length ? productLike : resolved;
  // The link that carries the product title is the product link; next best is the one wrapping a real product image.
  const titled = pool.find((entry) => entry.anchor.getAttribute('title')?.trim() === title || textOf(entry.anchor) === title);
  return (titled ?? pool.find((entry) => [...entry.anchor.querySelectorAll('img')].some((img) => !ICON_IMAGE.test(imageSource(img, base) ?? 'icon'))) ?? pool.find((entry) => entry.anchor.getAttribute('title')) ?? pool[0])?.url;
}

function supplierName(card: Element, hints: ExtractHints): string | undefined {
  const node = (hints.supplierSelector ? card.querySelector(hints.supplierSelector) : null) ?? card.querySelector('[class*="company"],[class*="supplier"],[class*="shop"],[class*="store"],[class*="seller"],[class*="comp"]');
  const name = node ? (node.getAttribute('title')?.trim() || textOf(node)) : '';
  return name && name.length <= 120 ? name : undefined;
}

/**
 * Store pages are parsed inside the extension page. Scripts, styles and inline
 * `on*=` handlers are removed first: they carry no product data, and Chrome
 * logs a CSP violation for every inline handler it sees (hundreds per scan).
 */
export function sanitizeHtml(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

/** Visible text of a page (scripts and tags removed), for bot-wall detection. */
export function visibleText(html: string): string {
  return sanitizeHtml(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

export function extractListings(html: string, baseUrl: string, hints: ExtractHints = {}): RawListing[] {
  const doc = new DOMParser().parseFromString(sanitizeHtml(html), 'text/html');
  return extractListingsFromDocument(doc, baseUrl, hints);
}

export function extractListingsFromDocument(doc: Document, baseUrl: string, hints: ExtractHints = {}): RawListing[] {
  const seen = new Set<string>();
  const listings: RawListing[] = [];
  for (const card of findProductCards(doc, hints)) {
    const title = bestTitle(card, hints);
    const url = bestUrl(card, baseUrl, hints, title);
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    // Numbers come from visible text only; hidden attributes such as `ads-data` carry flags (sample, trade assurance) worth reading as booleans.
    const text = textOf(card);
    const flags = `${text} ${[...card.querySelectorAll('[ads-data],[data-icon-alt],img[alt],img[title]')].map((node) => `${node.getAttribute('ads-data') ?? ''} ${node.getAttribute('data-icon-alt') ?? ''} ${node.getAttribute('alt') ?? ''} ${node.getAttribute('title') ?? ''}`).join(' ')}`;
    const imageUrl = productImage(card, baseUrl, url);
    const price = parsePrice(text, hints.currency);
    const moq = parseMoq(text);
    const sales = parseSales(text);
    const rating = parseRating(text);
    const reviews = parseReviews(text);
    const supplierYears = parseSupplierYears(text);
    const priceHidden = !price && PRICE_HIDDEN.test(text);
    const supplier = supplierName(card, hints);
    listings.push({
      title, url, position: listings.length + 1,
      verified: isVerifiedSupplier(flags), sample: hasSampleOffer(flags), dropship: hasDropshipOffer(flags),
      ...(imageUrl ? { imageUrl } : {}), ...(price ? { price } : {}), ...(moq !== undefined ? { moq } : {}), ...(sales !== undefined ? { sales } : {}),
      ...(rating !== undefined ? { rating } : {}), ...(reviews !== undefined ? { reviews } : {}), ...(supplierYears !== undefined ? { supplierYears } : {}), ...(supplier ? { supplierName: supplier } : {}), ...(priceHidden ? { priceHidden } : {}),
    });
  }
  return listings;
}
