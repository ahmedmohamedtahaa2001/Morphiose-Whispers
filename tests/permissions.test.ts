import { describe, expect, it } from 'vitest';
import { originPattern } from '../src/infra/browser/permissions';

describe('source permissions', () => {
  it('creates a host-scoped permission pattern', () => { expect(originPattern('https://news.example.com/feed.xml')).toBe('https://news.example.com/*'); });
});
