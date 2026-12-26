import { describe, expect, it } from 'vitest';

// #region middleware
import { createSecurityMiddleware } from '@craft-ts/core/server';
import type { CspDirectives } from '@craft-ts/core/server';

const directives: CspDirectives = {
  'img-src': ['https://images.example.com'],
  // The names a library gives its own Trusted Types policies.
  'trusted-types': ['dompurify'],
};

export const security = createSecurityMiddleware({ directives });
// #endregion middleware

// #region header
import { contentSecurityPolicy, createCspNonce } from '@craft-ts/core/server';

export function pageHeaders() {
  const nonce = createCspNonce();
  return {
    // Give the same nonce to `renderCraft({ cspNonce: nonce })`.
    nonce,
    headers: {
      'content-security-policy': contentSecurityPolicy(nonce, directives),
    },
  };
}
// #endregion header

// #region off
export const withoutTrustedTypes: CspDirectives = {
  'require-trusted-types-for': false,
  'trusted-types': false,
};
// #endregion off

describe('guide/app/content-security-policy.md', () => {
  it('adds sources to the default policy', () => {
    const { nonce, headers } = pageHeaders();
    const policy = headers['content-security-policy'];

    expect(policy).toContain(`script-src 'self' 'nonce-${nonce}'`);
    expect(policy).toContain("img-src 'self' data: https://images.example.com");
    expect(policy).toContain("require-trusted-types-for 'script'");
    expect(policy).toContain(
      'trusted-types craft-ts craft-ts#json-ld dompurify',
    );
    expect(security).toBeTypeOf('function');
  });

  it('removes the directives set to false', () => {
    expect(contentSecurityPolicy('abc', withoutTrustedTypes)).not.toContain(
      'trusted-types',
    );
  });
});
