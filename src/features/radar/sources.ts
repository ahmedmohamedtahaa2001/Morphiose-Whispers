import type { ExtractHints } from './extract';

/**
 * How Radar reaches a store:
 * - `http`: fetch the search URL and parse the server-rendered HTML.
 * - `render-url`: open the search URL in a background window (the user's real session), then extract the rendered DOM.
 * - `render-form`: open the homepage, type the query into the site's own search box, submit, then extract.
 */
export type RadarStrategy = 'http' | 'render-url' | 'render-form';
export type RadarSourceDef = {
  id: string; name: string; homepage: string; language: 'en' | 'zh'; strategy: RadarStrategy;
  /** `{q}` is replaced with the URL-encoded, language-appropriate query. */
  searchTemplate?: string;
  hints: ExtractHints; notes: string;
};

export const RADAR_SOURCES: RadarSourceDef[] = [
  { id: 'made-in-china', name: 'Made-in-China', homepage: 'https://www.made-in-china.com/', language: 'en', strategy: 'http', searchTemplate: 'https://www.made-in-china.com/productdirectory.do?word={q}&subaction=hunt&style=b&mode=and&code=0&comProvince=nolimit&order=0&isOpenCorrection=1', hints: { currency: 'USD' }, notes: 'Verified 2026-11-28: server-rendered, price + MOQ + supplier flags.' },
  { id: 'yiwugo', name: 'Yiwugo', homepage: 'https://en.yiwugo.com/', language: 'en', strategy: 'http', searchTemplate: 'https://en.yiwugo.com/search/s.html?queryKey={q}', hints: { currency: 'CNY' }, notes: 'Server-rendered, CN¥ price, MOQ, supplier years. The search field is `queryKey` (`q` is silently ignored).' },
  { id: '17zwd', name: '17zwd (Guangzhou apparel)', homepage: 'https://gz.17zwd.com/', language: 'zh', strategy: 'http', searchTemplate: 'https://gz.17zwd.com/sks.htm?so={q}', hints: { currency: 'CNY', productUrlPattern: /\/item\/\d+/ }, notes: 'Verified: server-rendered; images lazy-load (absent in HTML).' },
  { id: 'alibaba', name: 'Alibaba', homepage: 'https://www.alibaba.com/', language: 'en', strategy: 'render-url', searchTemplate: 'https://www.alibaba.com/trade/search?SearchText={q}', hints: { currency: 'USD' }, notes: 'Plain HTTP gets a captcha; needs a rendered tab with the user session.' },
  { id: 'dhgate', name: 'DHgate', homepage: 'https://www.dhgate.com/', language: 'en', strategy: 'render-url', searchTemplate: 'https://www.dhgate.com/wholesale/search.do?searchkey={q}', hints: { currency: 'USD' }, notes: 'Akamai blocks plain HTTP (403); render in a tab.' },
  { id: 'chinagoods', name: 'Chinagoods (Yiwu)', homepage: 'https://www.chinagoods.com/', language: 'zh', strategy: 'render-url', searchTemplate: 'https://www.chinagoods.com/search?keyword={q}', hints: { currency: 'CNY' }, notes: 'SPA: HTML is empty until rendered.' },
  { id: 'vvic', name: 'VVIC (Guangzhou apparel)', homepage: 'https://www.vvic.com/gz', language: 'zh', strategy: 'render-form', hints: { currency: 'CNY' }, notes: 'SPA; search via the site form.' },
  { id: 'go2', name: 'Go2 (shoes)', homepage: 'http://www.go2.cn/', language: 'zh', strategy: 'render-url', searchTemplate: 'http://www.go2.cn/search/1/1?q={q}', hints: { currency: 'CNY', titleSelector: '.characters', productUrlPattern: /\/product\/[a-z0-9]+\.html/ }, notes: 'Prices are shown only to logged-in members (登录看价): log in to go2.cn in this browser to get prices.' },
  { id: 'iyicaibao', name: 'Yicaibao (Yiwu)', homepage: 'https://www.iyicaibao.com/', language: 'zh', strategy: 'render-form', hints: { currency: 'CNY' }, notes: 'Search URL unknown; search via the site form.' },
  { id: 'makepolo', name: 'Makepolo', homepage: 'https://www.makepolo.com/', language: 'zh', strategy: 'render-form', hints: { currency: 'CNY' }, notes: 'Search endpoints refuse plain HTTP (403/404).' },
  { id: '53shop', name: '53shop', homepage: 'https://www.53shop.com/', language: 'zh', strategy: 'render-form', hints: { currency: 'CNY' }, notes: 'Search returned listings without prices over HTTP; best effort.' },
];

export function searchUrl(source: RadarSourceDef, query: string): string | undefined {
  return source.searchTemplate?.replaceAll('{q}', encodeURIComponent(query));
}
