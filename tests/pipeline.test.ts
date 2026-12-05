import { describe, expect, it } from 'vitest';
import { autoFollowUpAt, dueFollowUps, followUpStatus } from '../src/features/opportunities/pipeline';
import { parseSyncHours } from '../src/features/sync-settings';
import type { JobState } from '../src/infra/storage/types';

const NOW = new Date(2026, 11, 1, 15, 0).getTime();
const D = 86_400_000;

describe('job pipeline (shared by the extension and the app)', () => {
  it('sets a follow-up a week out at 10:00 when a job is first marked applied — never over an existing one', () => {
    const at = autoFollowUpAt({ status: 'saved' }, { status: 'applied' }, NOW)!;
    expect(new Date(at).getDate()).toBe(8);
    expect(new Date(at).getHours()).toBe(10);
    expect(autoFollowUpAt({ status: 'saved', followUpAt: NOW + D }, { status: 'applied' }, NOW)).toBeUndefined();
    expect(autoFollowUpAt({ status: 'applied' }, { status: 'applied' }, NOW)).toBeUndefined();
    expect(autoFollowUpAt({ status: 'saved' }, { status: 'interview' }, NOW)).toBeUndefined();
  });

  it('describes when a follow-up is due', () => {
    expect(followUpStatus(NOW - 2 * D, NOW)).toEqual({ label: 'Follow up · 2d overdue', tone: 'overdue' });
    expect(followUpStatus(NOW + 60_000, NOW)?.tone).toBe('today');
    expect(followUpStatus(NOW + D, NOW)?.label).toBe('Follow up tomorrow');
    expect(followUpStatus(NOW + 9 * D, NOW)).toEqual({ label: 'Follow up in 9d', tone: 'later' });
  });

  it('announces each due follow-up once, only for jobs still in the pipeline', () => {
    const states: JobState[] = [
      { jobId: 'a', status: 'applied', updatedAt: 0, followUpAt: NOW - D },
      { jobId: 'b', status: 'rejected', updatedAt: 0, followUpAt: NOW - D },
      { jobId: 'c', status: 'interview', updatedAt: 0, followUpAt: NOW + D },
    ];
    expect(dueFollowUps(states, {}, NOW).map((state) => state.jobId)).toEqual(['a']);
    expect(dueFollowUps(states, { a: NOW - D }, NOW)).toEqual([]);
    expect(dueFollowUps(states, { a: NOW - 3 * D }, NOW).map((state) => state.jobId)).toEqual(['a']);
  });

  it('accepts only the offered auto-sync choices (default hourly)', () => {
    expect([0.5, 1, 3, 6, 0].map(parseSyncHours)).toEqual([0.5, 1, 3, 6, 0]);
    expect(parseSyncHours(24)).toBe(1);
    expect(parseSyncHours(undefined)).toBe(1);
  });
});
