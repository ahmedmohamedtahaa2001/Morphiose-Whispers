import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

describe('extension security policy', () => {
  it('declares a self-only extension page CSP in the source config', async () => {
    const config = await readFile(path.join(process.cwd(), 'wxt.config.ts'), 'utf8');
    expect(config).toContain("script-src 'self'");
    expect(config).toContain("object-src 'self'");
    expect(config).not.toContain('unsafe-eval');
  });
});
