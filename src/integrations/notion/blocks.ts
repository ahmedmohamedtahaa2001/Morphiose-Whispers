/**
 * Sanitized article HTML → Notion blocks.
 * Notion limits: 2,000 characters per rich-text item, 100 rich-text items per block,
 * 100 blocks per request (callers batch with appendBlocks), external image URLs only.
 */
export type RichText = { type: 'text'; text: { content: string; link?: { url: string } | null }; annotations?: Partial<Record<'bold' | 'italic' | 'strikethrough' | 'underline' | 'code', boolean>> };
export type NotionBlock = Record<string, unknown> & { object: 'block'; type: string };

const MAX_TEXT = 2000;
const MAX_ITEMS = 100;
type Marks = NonNullable<RichText['annotations']>;

export function richText(content: string, marks: Marks = {}, link?: string): RichText[] {
  const items: RichText[] = [];
  for (let index = 0; index < content.length; index += MAX_TEXT) {
    items.push({ type: 'text', text: { content: content.slice(index, index + MAX_TEXT), ...(link ? { link: { url: link } } : {}) }, ...(Object.keys(marks).length ? { annotations: marks } : {}) });
  }
  return items;
}

function inline(node: Node, marks: Marks = {}, link?: string): RichText[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ');
    return text ? richText(text, marks, link) : [];
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (tag === 'br') return richText('\n', marks, link);
  const next: Marks = { ...marks };
  if (tag === 'strong' || tag === 'b') next.bold = true;
  if (tag === 'em' || tag === 'i') next.italic = true;
  if (tag === 'code') next.code = true;
  if (tag === 'u') next.underline = true;
  if (tag === 's' || tag === 'del') next.strikethrough = true;
  const href = tag === 'a' ? element.getAttribute('href') ?? undefined : undefined;
  const nextLink = href && /^https?:\/\//.test(href) && href.length <= 2000 ? href : link;
  return [...element.childNodes].flatMap((child) => inline(child, next, nextLink));
}

/** Merges adjacent runs with identical styling, trims the ends and caps the item count. */
function tidy(items: RichText[]): RichText[] {
  const merged: RichText[] = [];
  for (const item of items) {
    const last = merged[merged.length - 1];
    if (last && JSON.stringify(last.annotations ?? {}) === JSON.stringify(item.annotations ?? {}) && (last.text.link?.url ?? '') === (item.text.link?.url ?? '') && last.text.content.length + item.text.content.length <= MAX_TEXT) last.text.content += item.text.content;
    else merged.push({ ...item, text: { ...item.text } });
  }
  if (merged[0]) merged[0].text.content = merged[0].text.content.replace(/^\s+/, '');
  const tail = merged[merged.length - 1];
  if (tail) tail.text.content = tail.text.content.replace(/\s+$/, '');
  return merged.filter((item) => item.text.content.length > 0).slice(0, MAX_ITEMS);
}

const textBlock = (type: string, rich: RichText[], extra: Record<string, unknown> = {}): NotionBlock => ({ object: 'block', type, [type]: { rich_text: rich, ...extra } });

export function htmlToBlocks(html: string, maxBlocks = 1000): NotionBlock[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const blocks: NotionBlock[] = [];
  const push = (block: NotionBlock | undefined) => { if (block && blocks.length < maxBlocks) blocks.push(block); };
  const paragraph = (nodes: Node[]) => { const rich = tidy(nodes.flatMap((node) => inline(node))); if (rich.length) push(textBlock('paragraph', rich)); };
  const image = (element: Element, caption?: string) => {
    const src = element.getAttribute('src');
    if (src && /^https?:\/\//.test(src) && src.length <= 2000) push({ object: 'block', type: 'image', image: { type: 'external', external: { url: src }, ...(caption ? { caption: richText(caption.slice(0, MAX_TEXT)) } : {}) } });
  };
  const list = (element: Element, type: 'bulleted_list_item' | 'numbered_list_item') => {
    for (const item of [...element.children].filter((child) => child.tagName.toLowerCase() === 'li')) {
      const nested = [...item.children].filter((child) => /^(ul|ol)$/i.test(child.tagName));
      const rich = tidy([...item.childNodes].filter((child) => !(child instanceof Element && /^(ul|ol)$/i.test(child.tagName))).flatMap((child) => inline(child)));
      if (rich.length) push(textBlock(type, rich));
      // Nested lists are flattened one level (Notion children need a second request per item).
      for (const sub of nested) list(sub, sub.tagName.toLowerCase() === 'ol' ? 'numbered_list_item' : 'bulleted_list_item');
    }
  };
  const walk = (parent: Element) => {
    let loose: Node[] = [];
    const flush = () => { if (loose.length) paragraph(loose); loose = []; };
    for (const node of [...parent.childNodes]) {
      if (!(node instanceof Element)) { loose.push(node); continue; }
      const tag = node.tagName.toLowerCase();
      if (['strong', 'b', 'em', 'i', 'a', 'code', 'u', 's', 'del', 'sup', 'sub', 'mark', 'br'].includes(tag)) { loose.push(node); continue; }
      flush();
      if (/^h[1-6]$/.test(tag)) { const rich = tidy(inline(node)); if (rich.length) push(textBlock(tag === 'h1' ? 'heading_1' : tag === 'h2' ? 'heading_2' : 'heading_3', rich)); }
      else if (tag === 'p') paragraph([...node.childNodes]);
      else if (tag === 'ul') list(node, 'bulleted_list_item');
      else if (tag === 'ol') list(node, 'numbered_list_item');
      else if (tag === 'blockquote') { const rich = tidy(inline(node)); if (rich.length) push(textBlock('quote', rich)); }
      else if (tag === 'pre') { const code = node.textContent ?? ''; if (code.trim()) push(textBlock('code', richText(code.slice(0, MAX_TEXT * MAX_ITEMS)).slice(0, MAX_ITEMS), { language: 'plain text' })); }
      else if (tag === 'hr') push({ object: 'block', type: 'divider', divider: {} });
      else if (tag === 'img') image(node);
      else if (tag === 'figure') { const img = node.querySelector('img'); if (img) image(img, node.querySelector('figcaption')?.textContent?.trim()); else walk(node); }
      else if (tag === 'table') { for (const row of node.querySelectorAll('tr')) paragraph([doc.createTextNode([...row.children].map((cell) => cell.textContent?.trim()).join(' · '))]); }
      else walk(node);
    }
    flush();
  };
  walk(doc.body);
  return blocks;
}
