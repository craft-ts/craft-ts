import { describe, expect, it } from 'vitest';
import {
  defineReviewAttestConfig,
  reviewAttestHasVisualTargets,
  reviewAttestVisualSubjects,
} from './review-attest.ts';
import { defineVisualAppConfig } from './visual-app.ts';

describe('review attest configuration', () => {
  it('accepts an empty config as a valid no-op', () => {
    const config = defineReviewAttestConfig({});
    expect(config).toEqual({});
    expect(reviewAttestHasVisualTargets(config)).toBe(false);
  });

  it('derives the visual subjects of a page from its scenarios', () => {
    const config = defineReviewAttestConfig({
      visual: {
        app: defineVisualAppConfig({
          pages: [
            {
              id: 'home',
              route: '/',
              url: '/',
              component: 'component:home.ts:Home',
              scenarios: [
                {
                  id: 'happy-path',
                  label: 'Happy path',
                  category: 'happy-path',
                  mocks: { source: 'home.happy-path.ts', endpoints: [] },
                  steps: [
                    {
                      action: 'capture',
                      id: 'page',
                      expect: [{ kind: 'url', url: '/' }],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      },
    });
    expect(reviewAttestVisualSubjects(config)).toContain(
      'visual:component:home.ts:Home#app--home--happy%2Dpath--page--mobile',
    );
  });

  it('rejects malformed runtime values', () => {
    expect(() => defineReviewAttestConfig({ visual: 'yes' } as never)).toThrow(
      /visual must be an object/,
    );
    expect(() =>
      defineReviewAttestConfig({
        visual: { app: { pages: [] } },
      }),
    ).not.toThrow();
  });
});
