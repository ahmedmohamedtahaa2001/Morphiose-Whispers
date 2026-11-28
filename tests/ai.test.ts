import { describe, expect, it } from 'vitest';
import { builtInSummarizerAvailability, summarizeOnDemand } from '../src/features/ai/built-in';

describe('optional built-in AI', () => {
  it('shows unavailable without creating a network client or requiring a key', async () => {
    await expect(builtInSummarizerAvailability()).resolves.toBe('unavailable');
    await expect(summarizeOnDemand('local text')).rejects.toThrow('not available');
  });
});
