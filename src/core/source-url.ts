export type UrlValidation = { ok: true; url: URL } | { ok: false; code: 'invalid' | 'scheme' | 'credentials' | 'local'; message: string };

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLocaleLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  const match = host.match(/^172\.(\d{1,3})\./);
  return Boolean(match && Number(match[1]) >= 16 && Number(match[1]) <= 31);
}

export function validateSourceUrl(input: string): UrlValidation {
  let url: URL;
  try { url = new URL(input.trim()); } catch { return { ok: false, code: 'invalid', message: 'Enter a complete website or feed URL.' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, code: 'scheme', message: 'Only http and https source URLs are allowed.' };
  if (url.username || url.password) return { ok: false, code: 'credentials', message: 'URLs containing usernames or passwords are not allowed.' };
  if (isPrivateHostname(url.hostname)) return { ok: false, code: 'local', message: 'Local and private-network destinations are not allowed.' };
  url.hash = '';
  return { ok: true, url };
}
