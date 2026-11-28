export function originPattern(urlValue: string): string {
  const url = new URL(urlValue);
  return `${url.protocol}//${url.host}/*`;
}

export async function requestSourcePermission(urlValue: string): Promise<boolean> {
  const pattern = originPattern(urlValue);
  if (!globalThis.chrome?.permissions?.request) return true;
  return chrome.permissions.request({ origins: [pattern] });
}

export async function requestSourcePermissions(urlValues: string[]): Promise<boolean> {
  const origins = [...new Set(urlValues.map(originPattern))];
  if (!globalThis.chrome?.permissions?.request) return true;
  if (chrome.permissions.contains) {
    const alreadyGranted = await Promise.all(origins.map((origin) => chrome.permissions.contains({ origins: [origin] })));
    if (alreadyGranted.every(Boolean)) return true;
  }
  return chrome.permissions.request({ origins });
}

export async function revokeSourcePermission(urlValue: string): Promise<boolean> {
  const pattern = originPattern(urlValue);
  if (!globalThis.chrome?.permissions?.remove) return true;
  return chrome.permissions.remove({ origins: [pattern] });
}
