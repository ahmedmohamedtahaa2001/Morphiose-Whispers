import { db } from '../../infra/storage/db';
import { recordDailyActivity } from '../recap';
import { invalidateTasteProfile } from './taste';
import type { Article, BehaviorSignal, BehaviorSignalKind } from '../../infra/storage/types';

export const AFFINITY_MIN = 0.5;
export const AFFINITY_MAX = 1.5;

export async function recordBehaviorSignal(articleId: string, kind: BehaviorSignalKind, dwellBucket?: number): Promise<void> {
  const id = `${articleId}:${kind}`;
  const current = await db.signals.get(id);
  const signal: BehaviorSignal = { id, articleId, kind, count: (current?.count ?? 0) + 1, ...(dwellBucket === undefined ? {} : { dwellBucket }), updatedAt: Date.now() };
  await db.signals.put(signal);
  await recordDailyActivity(kind);
  invalidateTasteProfile();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('signal-taste-changed'));
  if ((kind === 'more_like_this' || kind === 'less_like_this') && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('signal-similarity-filter', { detail: { articleId, mode: kind === 'more_like_this' ? 'more' : 'less' } }));
  }
}

export function dwellBucket(seconds: number): number {
  return seconds < 15 ? 0 : seconds < 60 ? 1 : seconds < 180 ? 2 : 3;
}

/**
 * Records how long an article was actually read, on its existing "opened" signal (the open itself is
 * not counted again). Only ever raises the bucket, so a quick re-open never erases a long read.
 */
export async function recordDwell(articleId: string, seconds: number): Promise<void> {
  const bucket = dwellBucket(seconds);
  const id = `${articleId}:opened`;
  const current = await db.signals.get(id);
  if (current && (current.dwellBucket ?? 0) >= bucket) return;
  if (!current && bucket === 0) return;
  await db.signals.put({ id, articleId, kind: 'opened', count: current?.count ?? 1, dwellBucket: bucket, updatedAt: Date.now() });
  invalidateTasteProfile();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('signal-taste-changed'));
}

function affinityFromSignals(signals: BehaviorSignal[]): number {
  const positive = signals.filter((signal) => signal.kind === 'saved' || signal.kind === 'more_like_this').reduce((sum, signal) => sum + signal.count, 0);
  const negative = signals.filter((signal) => signal.kind === 'hidden' || signal.kind === 'less_like_this').reduce((sum, signal) => sum + signal.count, 0);
  return Math.max(AFFINITY_MIN, Math.min(AFFINITY_MAX, 1 + (positive - negative) * 0.1));
}

export async function affinityForArticle(article: Article, enabled = true): Promise<{ multiplier: number; reason?: string }> {
  if (!enabled) return { multiplier: 1 };
  const signals = await db.signals.toArray();
  const related = signals.filter((signal) => signal.articleId === article.id);
  const multiplier = affinityFromSignals(related);
  return { multiplier, ...(multiplier > 1 ? { reason: 'You often save this signal' } : multiplier < 1 ? { reason: 'You asked for less like this' } : {}) };
}

export async function adaptiveScore(article: Article, enabled = true): Promise<{ score: number; reasons: string[]; multiplier: number }> {
  const affinity = await affinityForArticle(article, enabled);
  return { score: article.score * affinity.multiplier, reasons: affinity.reason ? [...article.matchedReasons, affinity.reason] : article.matchedReasons, multiplier: affinity.multiplier };
}
