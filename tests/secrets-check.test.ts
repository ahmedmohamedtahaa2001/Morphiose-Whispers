import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanDirectory } from '../scripts/check-secrets.mjs';

describe('secret scanner', () => {
  it('passes the repository when no credential value is present', async () => {
    expect(await scanDirectory(process.cwd())).toEqual([]);
  });

  it('finds fake Gemini and Google credential values', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'morphiose-secrets-'));
    try {
      const envName = ['GOOGLE', '_API_KEY'].join('');
      const fakeKey = ['AIza', 'SyB123456789012345678901234567890'].join('');
      await writeFile(path.join(directory, 'fake.env'), `${envName}=${fakeKey}\n`);
      expect(await scanDirectory(directory)).toHaveLength(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
