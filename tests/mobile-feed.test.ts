import { describe, expect, it } from 'vitest';
import { articleTime, dayLabel } from '../mobile/src/screens/feed/feedHooks';

describe('mobile feed day grouping', () => {
  const now = new Date(2026, 10, 30, 15, 0); // Monday 30 Nov 2026, 15:00 local
  const at = (days: number, hour = 9) => new Date(2026, 10, 30 - days, hour).getTime();

  it('labels today, yesterday, the past week by weekday, then earlier', () => {
    expect(dayLabel(at(0, 0), now)).toBe('Today');
    expect(dayLabel(at(1, 23), now)).toBe('Yesterday');
    expect(dayLabel(at(2), now)).toBe('Saturday');
    expect(dayLabel(at(6), now)).toBe('Tuesday');
    expect(dayLabel(at(7), now)).toBe('Earlier');
  });

  it('never dates an article later than it was fetched, so post-dated feeds cannot pin the top', () => {
    expect(articleTime({ publishedAt: 5_000, fetchedAt: 3_000 })).toBe(3_000);
    expect(articleTime({ publishedAt: 1_000, fetchedAt: 3_000 })).toBe(1_000);
    expect(articleTime({ fetchedAt: 3_000 })).toBe(3_000);
  });
});
