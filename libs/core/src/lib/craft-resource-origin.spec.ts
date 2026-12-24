import { describe, expect, it } from 'vitest';
import {
  matchesResourceOriginPattern,
  parseResourceOriginPattern,
} from './craft-resource-origin';

describe('subdomain patterns of allowedResourceOrigins', () => {
  it.each([
    ['https://*.dood.com', '.dood.com', ''],
    ['https://*.dood.com:443', '.dood.com', ''],
    ['https://*.dood.com:8443', '.dood.com', '8443'],
    ['https://*.cdn.dood.com', '.cdn.dood.com', ''],
    ['https://*.xn--exmple-cua.com', '.xn--exmple-cua.com', ''],
  ])('reads %s', (entry, suffix, port) => {
    expect(parseResourceOriginPattern(entry)).toEqual({ suffix, port });
  });

  it('matches nothing through an entry that is not a pattern', () => {
    const url = new URL('https://cdn.dood.com/a.png');

    expect(matchesResourceOriginPattern('https://*.dood.com', url)).toBe(true);
    for (const entry of ['https://cdn.dood.com', 'https://*.com', '*']) {
      expect(matchesResourceOriginPattern(entry, url)).toBe(false);
    }
  });
});
