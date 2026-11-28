import { describe, expect, it, vi } from 'vitest';
import { estimateStorageUsage } from '../src/infra/storage/usage';

describe('storage usage estimate', () => {
  it('returns a normalized local usage ratio', async () => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { estimate: vi.fn().mockResolvedValue({ usage: 25, quota: 100 }) } });
    await expect(estimateStorageUsage()).resolves.toEqual({ usedBytes: 25, quotaBytes: 100, ratio: 0.25 });
  });
});
