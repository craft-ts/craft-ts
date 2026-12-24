import { describe, expect, it } from 'vitest';
import {
  matchesResourceOriginPattern,
  parseResourceOriginPattern,
} from './craft-resource-origin';

describe('subdomain patterns of allowedResourceOrigins', () => {
  it.each([
    ['https://*.example.com', '.example.com', ''],
    ['https://*.example.com:443', '.example.com', ''],
    ['https://*.example.com:8443', '.example.com', '8443'],
    ['https://*.cdn.example.com', '.cdn.example.com', ''],
    ['https://*.xn--exmple-cua.com', '.xn--exmple-cua.com', ''],
  ])('reads %s', (entry, suffix, port) => {
    expect(parseResourceOriginPattern(entry)).toEqual({ suffix, port });
  });

  it('matches nothing through an entry that is not a pattern', () => {
    const url = new URL('https://cdn.example.com/a.png');

    expect(matchesResourceOriginPattern('https://*.example.com', url)).toBe(
      true,
    );
    for (const entry of ['https://cdn.example.com', 'https://*.com', '*']) {
      expect(matchesResourceOriginPattern(entry, url)).toBe(false);
    }
  });
});
