import type { JobState } from '../../infra/storage/types';

/** Stages tracked in the Pipeline view, most urgent first. */
export const PIPELINE_STATUSES: JobState['status'][] = ['interview', 'offer', 'applied', 'saved'];
export const FOLLOW_UP_DAYS = 7;

/** Applying starts the clock: a follow-up a week later at 10:00 local, unless one is already set. */
export function autoFollowUpAt(previous: Pick<JobState, 'status' | 'followUpAt'> | undefined, patch: Partial<JobState>, now = Date.now()): number | undefined {
  if (patch.status !== 'applied' || previous?.status === 'applied' || previous?.followUpAt || patch.followUpAt !== undefined) return undefined;
  const date = new Date(now + FOLLOW_UP_DAYS * 86_400_000);
  date.setHours(10, 0, 0, 0);
  return date.getTime();
}

/** When a follow-up is due, in words, and how urgent it is. */
export function followUpStatus(followUpAt: number | undefined, now = Date.now()): { label: string; tone: 'overdue' | 'today' | 'soon' | 'later' } | undefined {
  if (!followUpAt) return undefined;
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const dueDay = new Date(followUpAt); dueDay.setHours(0, 0, 0, 0);
  const days = Math.round((dueDay.getTime() - startOfToday.getTime()) / 86_400_000);
  if (days < 0) return { label: `Follow up · ${-days}d overdue`, tone: 'overdue' };
  if (days === 0) return { label: 'Follow up today', tone: 'today' };
  if (days === 1) return { label: 'Follow up tomorrow', tone: 'soon' };
  return { label: `Follow up in ${days}d`, tone: days <= 3 ? 'soon' : 'later' };
}

/** Follow-ups that are due now and have not been announced yet (each due date is announced once). */
export function dueFollowUps(states: JobState[], announced: Record<string, number>, now = Date.now()): JobState[] {
  return states.filter((state) => state.followUpAt && state.followUpAt <= now && PIPELINE_STATUSES.includes(state.status) && announced[state.jobId] !== state.followUpAt)
    .sort((a, b) => a.followUpAt! - b.followUpAt!);
}
