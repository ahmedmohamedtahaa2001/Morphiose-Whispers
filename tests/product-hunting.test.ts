import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/infra/storage/db';
import type { HuntListing } from '../src/infra/storage/types';
import { analyzeTitle, suggestChineseQuery } from '../src/features/radar/lexicon';
import { canonicalListingUrl, mergeListing, normalizeListing } from '../src/features/radar/listings';
import { clusterListings } from '../src/features/radar/cluster';
import { estimateRetail, scoreClusters, tierFor } from '../src/features/radar/score';
import { candidatesToCsv, fetchHtml, isBlockedPage, loadHuntBoard, makeQuery, permissionRequest, scanHunt } from '../src/features/radar/service';
import { extractListings, sanitizeHtml } from '../src/features/radar/extract';
import { parseSupplierYears } from '../src/features/radar/parse';
import { isRelevant } from '../src/features/radar/listings';
import { RADAR_SOURCES, searchUrl } from '../src/features/radar/sources';
import type { PageRenderer } from '../src/features/radar/render';

const NOW = Date.UTC(2026, 10, 28);
const settings = { retailMin: 15, retailMax: 70, maxUnitCostUsd: 25, maxMoq: 500 };

function listing(patch: Partial<HuntListing> & { title: string; sourceId: string }): HuntListing {
  const analysis = analyzeTitle(patch.title);
  return { id: `${patch.sourceId}:${patch.title}`, url: `https://${patch.sourceId}.example.com/product/${encodeURIComponent(patch.title)}`, verified: false, sample: false, dropship: false, position: 1, pageSize: 30, query: 'q', attrs: analysis.attrs, tokens: analysis.tokens, language: analysis.language, ...(analysis.type ? { type: analysis.type } : {}), firstSeenAt: NOW, lastSeenAt: NOW, seenCount: 1, baseline: true, history: [{ at: NOW, position: 1 }], ...patch };
}

describe('product hunting lexicon', () => {
  it('maps English and Chinese titles onto the same concepts', () => {
    expect(analyzeTitle('360 Rotate Magnetic Car Phone Holders for iPhone')).toMatchObject({ type: 'phone-holder', language: 'en' });
    expect(analyzeTitle('360 Rotate Magnetic Car Phone Holders').attrs).toEqual(expect.arrayContaining(['magnetic', 'adjustable']));
    expect(analyzeTitle('磁吸车载手机支架 360度旋转')).toMatchObject({ type: 'phone-holder', language: 'zh' });
    expect(analyzeTitle('磁吸车载手机支架').attrs).toContain('magnetic');
  });
  it('translates a search into a Chinese keyword when concepts are known', () => {
    expect(suggestChineseQuery('magnetic phone holder')).toBe('磁吸手机支架');
    expect(suggestChineseQuery('knit dress')).toBe('针织连衣裙');
    expect(suggestChineseQuery('quantum flux widget')).toBeUndefined();
    expect(makeQuery('  pet hair remover ')).toMatchObject({ en: 'pet hair remover', zh: '除毛器' });
  });
});

describe('product hunting listings', () => {
  it('strips tracking parameters so the same product keeps one id', () => {
    expect(canonicalListingUrl('https://gz.17zwd.com/item/168838007?spm=0.42.abc&')).toBe('https://gz.17zwd.com/item/168838007');
    expect(canonicalListingUrl('https://x.com/detail?id=5&utm_source=a')).toBe('https://x.com/detail?id=5');
  });
  it('converts CNY to USD and merges history without losing first-seen or old fields', () => {
    const raw = { title: '磁吸车载手机支架', url: 'https://a.example.com/item/1?spm=1', price: { min: 14.4, max: 21.6, currency: 'CNY' as const }, sales: 100, position: 3, verified: false, sample: false, dropship: true };
    const first = normalizeListing(raw, { sourceId: 'yiwugo', query: 'q', pageSize: 30, cnyPerUsd: 7.2, now: NOW });
    expect(first).toMatchObject({ priceMinUsd: 2, priceMaxUsd: 3, type: 'phone-holder', language: 'zh' });
    const second = normalizeListing({ ...raw, sales: undefined, position: 1 }, { sourceId: 'yiwugo', query: 'q', pageSize: 30, cnyPerUsd: 7.2, now: NOW + 86_400_000 });
    const merged = mergeListing(mergeListing(undefined, first, { baseline: true }), second, { baseline: false });
    expect(merged).toMatchObject({ firstSeenAt: NOW, seenCount: 2, sales: 100, baseline: true, position: 1 });
    expect(merged.history).toHaveLength(2);
  });
});

describe('product hunting clustering', () => {
  it('groups one product across stores and languages but keeps different products apart', () => {
    const clusters = clusterListings([
      listing({ sourceId: 'made-in-china', title: 'Magnetic Car Phone Holder 360 Rotate Dashboard Mount' }),
      listing({ sourceId: 'alibaba', title: 'Strong Magnetic Phone Holder for Car Dashboard', firstSeenAt: NOW + 1 }),
      listing({ sourceId: 'chinagoods', title: '磁吸车载手机支架', firstSeenAt: NOW + 2 }),
      listing({ sourceId: 'alibaba', title: 'Foldable Silicone Pet Bowl Travel', firstSeenAt: NOW + 3 }),
      listing({ sourceId: 'yiwugo', title: 'Knit Midi Dress Women Autumn', firstSeenAt: NOW + 4 }),
    ]);
    const holder = clusters.find((cluster) => cluster.type === 'phone-holder')!;
    expect(holder.listings.map((item) => item.sourceId).sort()).toEqual(['alibaba', 'chinagoods', 'made-in-china']);
    expect(clusters).toHaveLength(3);
    // Oldest listing leads, so the id is stable when newer listings arrive.
    expect(holder.id).toBe('made-in-china:Magnetic Car Phone Holder 360 Rotate Dashboard Mount');
  });
});

describe('product hunting score', () => {
  it('uses a falling markup curve for retail estimates', () => {
    expect(estimateRetail(4) / 4).toBeGreaterThan(estimateRetail(30) / 30);
    expect(estimateRetail(100)).toBeCloseTo(200, 0);
  });
  it('ranks a validated, cheap, low-MOQ, selling product above a bulky single-supplier one and explains why', () => {
    const winner = ['made-in-china', 'alibaba', 'dhgate'].map((sourceId, index) => listing({ sourceId, title: `Magnetic Car Phone Holder Dashboard ${['A', 'B', 'C'][index]}`, priceMinUsd: 1.5 + index * 0.3, moq: 2, sales: 2000, verified: true, supplierYears: 8, supplierName: `S${index}`, firstSeenAt: NOW + index }));
    const loser = [listing({ sourceId: 'makepolo', title: 'Wooden Sofa Living Room Furniture', priceMinUsd: 180, moq: 50, firstSeenAt: NOW + 10 })];
    const [first, second] = scoreClusters(clusterListings([...winner, ...loser]), { settings, now: NOW });
    expect(first!.type).toBe('phone-holder');
    expect(first!.score).toBeGreaterThan(second!.score + 20);
    expect(first!.reasons.length).toBeGreaterThan(0);
    expect(first!.economics.profitUsd).toBeGreaterThan(5);
    expect(second!.risks.map((risk) => risk.risk)).toContain('bulky');
    expect(first!.factors.reduce((sum, factor) => sum + factor.weight, 0)).toBeCloseTo(1, 5);
  });
  it('penalises brand / IP listings hard', () => {
    const plain = scoreClusters(clusterListings([listing({ sourceId: 'dhgate', title: 'Plush Toy Keychain', priceMinUsd: 2, sales: 500 })]), { settings, now: NOW })[0]!;
    const branded = scoreClusters(clusterListings([listing({ sourceId: 'dhgate', title: 'Pokemon Plush Toy Keychain', priceMinUsd: 2, sales: 500 })]), { settings, now: NOW })[0]!;
    expect(branded.risks[0]?.risk).toBe('brand');
    expect(branded.score).toBeLessThan(plain.score * 0.7);
  });
  it('treats momentum as unknown until a second scan, then rewards rising sales and rank', () => {
    const base = { sourceId: 'dhgate', title: 'LED Sunset Lamp Projector Night Light', priceMinUsd: 4, sales: 200 };
    const flat = scoreClusters(clusterListings([listing(base)]), { settings, now: NOW })[0]!;
    expect(flat.factors.find((factor) => factor.key === 'momentum')).toMatchObject({ known: false, value: 0.5 });
    const rising = scoreClusters(clusterListings([listing({ ...base, sales: 600, position: 2, history: [{ at: NOW - 7 * 86_400_000, sales: 200, position: 20 }, { at: NOW, sales: 600, position: 2 }] })]), { settings, now: NOW })[0]!;
    const momentum = rising.factors.find((factor) => factor.key === 'momentum')!;
    expect(momentum.known).toBe(true);
    expect(momentum.value).toBeGreaterThan(0.8);
  });
  it('only calls something "winning" when the data behind it is solid', () => {
    expect(tierFor(80, 0.4)).toBe('promising');
    expect(tierFor(80, 0.8)).toBe('winning');
    expect(tierFor(40, 0.9)).toBe('skip');
  });
});

const micPage = (n: number, price = '1.20') => `<html><body><ul>${Array.from({ length: n }, (_, i) => `<li class="prod"><a href="https://s${i}.en.made-in-china.com/product/AB${i}/China-Magnetic-Phone-Holder.html"><img src="https://image.made-in-china.com/p${i}.webp"></a><h2 class="product-name"><a href="https://s${i}.en.made-in-china.com/product/AB${i}/China-Magnetic-Phone-Holder.html">Magnetic Car Phone Holder Model ${i}</a></h2><strong>US$${price}-2.00</strong> 10 Pieces (MOQ) <span class="company-name">Supplier ${i} Co.</span></li>`).join('')}</ul></body></html>`;
const zhPage = `<html><body>${Array.from({ length: 4 }, (_, i) => `<div class="goods"><a href="https://gz.17zwd.com/item/${9000 + i}?spm=x"><img src="https://img.17zwd.com/${i}.jpg"></a><span class="goods-title">磁吸车载手机支架 款${i}</span><span>¥${12 + i}.00</span><span>${100 * (i + 1)}人付款</span></div>`).join('')}</body></html>`;

describe('product hunting scan', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('scans http and rendered stores, isolates failures, and builds a ranked board', async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes('made-in-china')) return new Response(micPage(4), { headers: { 'content-type': 'text/html; charset=utf-8' } });
      if (href.includes('17zwd')) return new Response(zhPage, { headers: { 'content-type': 'text/html' } });
      return new Response('nope', { status: 503 });
    }) as unknown as typeof fetch;
    const renderer: PageRenderer = { renderUrl: vi.fn(async () => ({ html: '<html><body>Please slide to verify</body></html>', url: 'https://www.alibaba.com/' })), renderSearchForm: vi.fn(async () => { throw new Error('Could not find the site search box.'); }), close: vi.fn(async () => {}) };
    const query = makeQuery('magnetic phone holder');
    const outcomes = await scanHunt({ queries: [query], sourceIds: ['made-in-china', '17zwd', 'yiwugo', 'alibaba', 'vvic'], fetchImpl, renderer, now: NOW });
    expect(Object.fromEntries(outcomes.map((outcome) => [outcome.sourceId, outcome.status]))).toEqual({ 'made-in-china': 'ok', '17zwd': 'ok', yiwugo: 'blocked', alibaba: 'blocked', vvic: 'error' });
    // Yiwugo's 503 to a direct request fell back to a real tab, which hit the bot wall.
    expect(renderer.renderUrl).toHaveBeenCalledWith(expect.stringContaining('en.yiwugo.com'));
    expect(renderer.close).toHaveBeenCalled();
    expect((await db.huntSources.get('alibaba'))?.lastError).toContain('bot check');
    // The Chinese store was searched with the translated keyword.
    expect(String(vi.mocked(fetchImpl).mock.calls.find(([url]) => String(url).includes('17zwd'))?.[0])).toContain(encodeURIComponent('磁吸手机支架'));
    const board = await loadHuntBoard({ now: NOW });
    expect(board.listingCount).toBe(8);
    const top = board.candidates[0]!;
    expect(top.stats.platforms.sort()).toEqual(['17zwd', 'made-in-china']);
    expect(top.stats.salesTotal).toBe(1000);
    expect(candidatesToCsv(board.candidates).split('\n')[0]).toContain('score,tier,confidence');
  });

  it('marks first-scan listings as baseline and newly appearing ones as fresh on the next scan', async () => {
    const query = makeQuery('magnetic phone holder');
    const first = vi.fn(async () => new Response(micPage(3))) as unknown as typeof fetch;
    await scanHunt({ queries: [query], sourceIds: ['made-in-china'], fetchImpl: first, now: NOW });
    const second = vi.fn(async () => new Response(micPage(5))) as unknown as typeof fetch;
    await scanHunt({ queries: [query], sourceIds: ['made-in-china'], fetchImpl: second, now: NOW + 3 * 86_400_000 });
    const listings = await db.huntListings.toArray();
    expect(listings.filter((item) => item.baseline)).toHaveLength(3);
    expect(listings.filter((item) => !item.baseline)).toHaveLength(2);
    expect(listings.find((item) => item.baseline)?.history).toHaveLength(2);
  });

  it('skips Chinese-only stores when no Chinese keyword is known', async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const [outcome] = await scanHunt({ queries: [makeQuery('quantum flux widget')], sourceIds: ['17zwd'], fetchImpl, now: NOW });
    expect(outcome).toMatchObject({ status: 'skipped' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('decodes GB2312 pages from their meta charset', async () => {
    const bytes = new Uint8Array([...new TextEncoder().encode('<meta charset=gb2312>'), 0xca, 0xd6, 0xbb, 0xfa]); // 手机 in GBK
    const html = await fetchHtml('https://www.53shop.com/', vi.fn(async () => new Response(bytes)) as unknown as typeof fetch);
    expect(html).toContain('手机');
  });

  it('asks for scripting only when a rendered store is involved', () => {
    expect(permissionRequest(['made-in-china']).permissions).toBeUndefined();
    expect(permissionRequest(['made-in-china', 'alibaba'])).toMatchObject({ permissions: ['scripting'], origins: expect.arrayContaining(['https://www.made-in-china.com/*', 'https://www.alibaba.com/*']) });
  });
});

describe('product hunting head noun', () => {
  it('takes the first product noun in English and the last in Chinese', () => {
    expect(analyzeTitle('Fashion Phone Case Kickstand with Phone Holder Ring').type).toBe('phone-case');
    expect(analyzeTitle('韩国气质针织毛衣连衣裙').type).toBe('dress');
  });
});

describe('product hunting regressions found by the live browser QA run', () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it('searches Yiwugo with its real field name (it silently ignores `q`)', () => {
    expect(searchUrl(RADAR_SOURCES.find((source) => source.id === 'yiwugo')!, 'phone holder')).toContain('queryKey=phone%20holder');
  });

  it('drops search padding that has nothing to do with the keyword', () => {
    const query = makeQuery('magnetic phone holder');
    const analysed = (title: string) => ({ title, ...analyzeTitle(title) });
    expect(isRelevant(analysed('Magnetic Car Phone Holder Dashboard'), query)).toBe(true);
    expect(isRelevant(analysed('磁吸车载手机支架'), query)).toBe(true);
    expect(isRelevant(analysed('danm electric drill power tools'), query)).toBe(false);
    expect(isRelevant(analysed('new house european table runner'), query)).toBe(false);
    expect(isRelevant(analysed('韩国气质针织连衣裙'), query)).toBe(false);
  });

  it('keeps cards whose price is behind a login and reads supplier age in days (Go2)', () => {
    const card = (i: number) => `<li class="pro-item-220"><div class="img-box"><img data-url="//go2.i.ximgs.net/${i}.jpg" src="/p.gif"></div><div class="cont-wrap"><div class="name">冬青&amp;SDQ53${i}</div><div class="characters">通勤粗跟凉鞋款${i}</div><div class="price-msg" onclick="layout();">登录看价</div></div><div class="hover-wrap"><span class="label">注册时间：</span><span class="text">3105天</span></div><a href="/product/abc${i}.html?from=Search"></a></li>`;
    const listings = extractListings(`<ul>${[1, 2, 3].map(card).join('')}</ul>`, 'http://www.go2.cn/search/1/1');
    expect(listings).toHaveLength(3);
    expect(listings[0]).toMatchObject({ priceHidden: true, url: 'http://www.go2.cn/product/abc1.html?from=Search' });
    expect(listings[0]!.price).toBeUndefined();
    expect(listings[0]!.supplierYears).toBeCloseTo(8.5, 1);
    expect(parseSupplierYears('注册时间：730天')).toBe(2);
  });

  it('ignores identifier-like alt text as a title (Yicaibao "product_picUrl")', () => {
    const card = (i: number) => `<div class="goods"><a href="/shop/11${i}"><img src="https://img.example.com/${i}.jpg" alt="product_picUrl"></a><p class="goods-title">磁吸车载手机支架 款${i}</p><span>¥${i}.50</span></div>`;
    const [first] = extractListings(`<section>${[1, 2, 3].map(card).join('')}</section>`, 'https://www.iyicaibao.com/');
    expect(first!.title).toBe('磁吸车载手机支架 款1');
  });

  it('detects bot walls from visible text, not from scripts that mention captcha', () => {
    expect(isBlockedPage('<html><head><title>chinagoods</title><script>loadCaptcha()</script></head><body><div id="app"></div></body></html>')).toBe(false);
    expect(isBlockedPage('<html><title>CAPTCHA Verification</title><body>Please drag the slider to verify</body></html>')).toBe(true);
    expect(isBlockedPage('<html><body>访问暂时受限 本次请求触发了安全防护</body></html>')).toBe(true);
  });

  it('strips scripts and inline handlers before parsing (Chrome logged hundreds of CSP errors per scan)', () => {
    const clean = sanitizeHtml('<img src="a.jpg" onerror="this.src=\'b.jpg\'"><div onclick=go()>x</div><script>alert(1)</script>');
    expect(clean).not.toMatch(/onerror|onclick|<script/);
    expect(clean).toContain('src="a.jpg"');
  });

  it('records results dropped as off-topic on the store health row', async () => {
    const mixed = `<ul>${['Magnetic Car Phone Holder A', 'Magnetic Car Phone Holder B', 'Electric Drill Power Tool', 'Table Runner Cloth'].map((title, i) => `<li class="prod"><a href="https://s${i}.en.made-in-china.com/product/X${i}/x.html"><img src="https://image.made-in-china.com/${i}.webp"></a><h2><a href="https://s${i}.en.made-in-china.com/product/X${i}/x.html">${title}</a></h2><strong>US$1.20</strong></li>`).join('')}</ul>`;
    await scanHunt({ queries: [makeQuery('magnetic phone holder')], sourceIds: ['made-in-china'], fetchImpl: vi.fn(async () => new Response(mixed)) as unknown as typeof fetch, now: NOW });
    expect(await db.huntListings.count()).toBe(2);
    expect(await db.huntSources.get('made-in-china')).toMatchObject({ lastStatus: 'ok', lastCount: 2, lastOffTopic: 2 });
  });
});
