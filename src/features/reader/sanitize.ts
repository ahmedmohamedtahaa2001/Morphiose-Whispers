/**
 * Allowlist sanitizer for article HTML shown in the reader (extension pages and the Android
 * WebView) and converted into Notion blocks. Third-party markup never reaches the DOM unchecked:
 * only text-structure tags survive, attributes are reduced to safe links/images, and every URL is
 * resolved to an absolute http(s) address. Scripts, styles, frames, forms, SVG and event handlers
 * are dropped entirely.
 */
const KEEP = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'em', 'i', 'strong', 'b', 'u', 's', 'del', 'mark', 'a', 'img', 'figure', 'figcaption', 'br', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'sup', 'sub']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'noscript', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'svg', 'math', 'canvas', 'video', 'audio', 'template', 'link', 'meta', 'nav', 'footer', 'aside']);

function absoluteHttpUrl(value: string | null, base: string): string | undefined {
  if (!value) return undefined;
  try { const url = new URL(value.trim(), base); return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined; } catch { return undefined; }
}

/** Picks the best image source, including lazy-loading attributes Medium and WordPress use. */
function imageSource(element: Element, base: string): string | undefined {
  const srcset = element.getAttribute('srcset') ?? element.getAttribute('data-srcset');
  const fromSrcset = srcset?.split(',').map((part) => part.trim().split(/\s+/)[0]).filter(Boolean).pop();
  return absoluteHttpUrl(element.getAttribute('data-src') ?? element.getAttribute('src') ?? fromSrcset ?? null, base);
}

export function sanitizeArticleHtml(html: string, baseUrl: string, doc: Document = document): string {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const output = doc.createElement('div');
  const copy = (source: Node, target: Node) => {
    for (const child of [...source.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) { target.appendChild(doc.createTextNode(child.textContent ?? '')); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = child as Element;
      const tag = element.tagName.toLowerCase();
      if (DROP_WITH_CONTENT.has(tag)) continue;
      if (!KEEP.has(tag)) { copy(element, target); continue; } // unwrap div/span/section…, keep their text
      if (tag === 'img') {
        const src = imageSource(element, baseUrl);
        if (!src) continue;
        const image = doc.createElement('img');
        image.setAttribute('src', src);
        image.setAttribute('alt', (element.getAttribute('alt') ?? '').slice(0, 300));
        image.setAttribute('loading', 'lazy');
        image.setAttribute('referrerpolicy', 'no-referrer');
        target.appendChild(image);
        continue;
      }
      const clean = doc.createElement(tag);
      if (tag === 'a') {
        const href = absoluteHttpUrl(element.getAttribute('href'), baseUrl);
        if (href) { clean.setAttribute('href', href); clean.setAttribute('target', '_blank'); clean.setAttribute('rel', 'noopener noreferrer nofollow'); }
      }
      if ((tag === 'td' || tag === 'th') && /^\d{1,2}$/.test(element.getAttribute('colspan') ?? '')) clean.setAttribute('colspan', element.getAttribute('colspan')!);
      copy(element, clean);
      // Drop empty wrappers left behind by unwrapping (keeps the layout tidy).
      if (!['br', 'hr', 'td', 'th'].includes(tag) && !clean.textContent?.trim() && !clean.querySelector('img')) continue;
      target.appendChild(clean);
    }
  };
  copy(parsed.body, output);
  return output.innerHTML;
}

const normalizeTitle = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Final pass for display: removes the article's own title when Readability left it at the top of
 * the body (the reader shows the title above), plus image-viewer captions Medium adds
 * ("Press enter or click to view image in full size").
 */
export function tidyArticleHtml(html: string, title: string, doc: Document = document): string {
  // <template> parses inertly: no image requests while tidying.
  const template = doc.createElement('template');
  template.innerHTML = html;
  const container = template.content;
  const first = container.firstElementChild;
  if (first && /^H[1-3]$/.test(first.tagName) && normalizeTitle(first.textContent ?? '') === normalizeTitle(title)) first.remove();
  for (const element of [...container.querySelectorAll('p, figcaption')]) {
    if (/^(press enter or click to view image in full size|photo by .{0,60} on unsplash)$/i.test((element.textContent ?? '').trim()) && element.tagName === 'P') element.remove();
    else if (/^press enter or click to view image in full size$/i.test((element.textContent ?? '').trim())) element.remove();
  }
  const out = doc.createElement('div');
  out.append(container);
  return out.innerHTML;
}
