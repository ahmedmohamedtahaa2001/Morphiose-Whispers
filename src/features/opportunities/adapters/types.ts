import type { JobDraft } from '../../../core/jobs';
import type { JobSource, OpportunitySettings } from '../../../infra/storage/types';

export type AdapterFetchResult = { kind: 'ok'; jobs: JobDraft[]; etag?: string; lastModified?: string } | { kind: 'not_modified' };
export type AdapterContext = { fetchImpl?: typeof fetch; settings?: OpportunitySettings; now?: number };
export interface SourceAdapter {
  readonly id: JobSource['adapter'];
  fetch(source: JobSource, context?: AdapterContext): Promise<AdapterFetchResult>;
}
