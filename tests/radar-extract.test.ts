import { describe, expect, it } from 'vitest';
import { extractListings } from '../src/features/radar/extract';
import { parseMoq, parsePrice, parseSales } from '../src/features/radar/parse';

describe('radar parsers', () => {
  it('reads USD and CNY prices and ranges', () => {
    expect(parsePrice('US$0.59-1.29 (FOB Price)')).toEqual({ min: 0.59, max: 1.29, currency: 'USD' });
    expect(parsePrice('CN¥ 350.00')).toEqual({ min: 350, max: 350, currency: 'CNY' });
    expect(parsePrice('批发价 12.5元')?.currency).toBe('CNY');
  });
  it('separates MOQ from sales and ignores placeholder MOQs', () => {
    expect(parseMoq('CN¥ 35.00 Min. Order: 10 pcs')).toBe(10);
    expect(parseMoq('100 Pieces (MOQ)')).toBe(100);
    expect(parseMoq('Min. Order: 88888888 pcs')).toBeUndefined();
    expect(parseMoq('2件起批')).toBe(2);
    expect(parseSales('Min. Order: 10 pcs')).toBeUndefined();
    expect(parseSales('1.2万人付款')).toBe(12000);
    expect(parseSales('356 sold')).toBe(356);
  });
});

describe('radar card extraction', () => {
  const card = (i: number) => `<li class="item item-${i}"><a href="https://acme${i}.example.com/"><img src="https://img.example.com/logo${i}.jpg"></a>
    <a href="/product/${100000 + i}.html"><img data-src="https://img.example.com/p${i}.webp" src="/space.webp"></a>
    <h2 class="product-name"><a href="/product/${100000 + i}.html">Magnetic Car Phone Holder Model ${i}</a></h2>
    <strong>US$1.${i}0-2.00</strong> <span>100 Pieces (MOQ)</span><img src="/icon-new/star-light.png" width="16"></li>`;
  const html = `<html><body><aside><img src="/banner.jpg"> Sale US$9</aside><ul>${[1, 2, 3, 4].map(card).join('')}</ul></body></html>`;
  it('finds the repeated grid and picks product link, title, photo, price and MOQ', () => {
    const listings = extractListings(html, 'https://www.example.com/');
    expect(listings).toHaveLength(4);
    expect(listings[0]).toMatchObject({ title: 'Magnetic Car Phone Holder Model 1', url: 'https://www.example.com/product/100001.html', imageUrl: 'https://img.example.com/p1.webp', price: { min: 1.1, max: 2, currency: 'USD' }, moq: 100, position: 1 });
  });
});
