// @vitest-environment node
/**
 * Full pipeline against the real internet. Skipped unless LIVE_NET=1.
 * Optionally LIVE_OUT=/dir writes the stored jobs to qa-jobs.json for UI QA.
 */
import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { db } from '../../src/infra/storage/db';
import { ensureOpportunityDefaults, recommendedSources, refreshOpportunitySources } from '../../src/features/opportunities/service';

describe.skipIf(!process.env.LIVE_NET)('live network refresh of the remote & freelance pack', () => {
  it('fetches every recommended source and stores scored jobs', async () => {
    await db.delete(); await db.open();
    await ensureOpportunityDefaults();
    const pack = recommendedSources(await db.jobSources.toArray());
    await Promise.all(pack.map((source) => db.jobSources.update(source.id, { enabled: true })));
    const result = await refreshOpportunitySources({ fetchImpl: (input, init) => fetch(input, { ...init, headers: { ...(init?.headers ?? {}), 'User-Agent': 'Mozilla/5.0 MORPHIOSE-QA' } }) });
    for (const source of result.sources) console.log(`  ${source.error ? '✗' : '✓'} ${source.name.padEnd(62)} ${String(source.count).padStart(4)} ${source.error ?? ''}`);
    const jobs = await db.jobs.toArray();
    console.log(`PACK ${pack.length} sources · stored ${jobs.length} jobs · failures ${result.failures}`);
    if (process.env.LIVE_OUT) writeFileSync(path.join(process.env.LIVE_OUT, 'qa-jobs.json'), JSON.stringify(jobs));
    expect(jobs.length).toBeGreaterThan(100);
  }, 240_000);
});
