import { expect, test, type Page } from '@playwright/test';

/**
 * What the browser did with one transition the router asked for: the
 * `::view-transition` pseudo-elements it animated, or `'skipped'` when it gave
 * the transition up before its first frame.
 */
type RecordedTransition = string[] | 'skipped' | 'pending';

type RecordingWindow = Window & { __viewTransitions: RecordedTransition[] };

/**
 * Only a browser tells an animated transition from one that is skipped: a
 * simulated `startViewTransition` runs the swap in both cases.
 */
async function recordViewTransitions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const recorded: RecordedTransition[] = [];
    (window as unknown as RecordingWindow).__viewTransitions = recorded;
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = ((update: () => void) => {
      const index = recorded.push('pending') - 1;
      const transition = start(update);
      transition.ready.then(
        () => {
          recorded[index] = document
            .getAnimations()
            .map(
              (animation) =>
                (animation.effect as KeyframeEffect | null)?.pseudoElement ??
                '',
            )
            .filter((pseudo) => pseudo.startsWith('::view-transition'));
        },
        () => {
          recorded[index] = 'skipped';
        },
      );
      return transition;
    }) as typeof document.startViewTransition;
  });
}

const viewTransitions = (page: Page): Promise<RecordedTransition[]> =>
  page.evaluate(() => (window as unknown as RecordingWindow).__viewTransitions);

const animated = (transition: RecordedTransition | undefined): boolean =>
  Array.isArray(transition) && transition.length > 0;

test.describe('outlet-driven view transitions', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('animates the swap between two pages, shared element included, and not the first display', async ({
    page,
  }) => {
    await recordViewTransitions(page);
    await page.goto('/view-transitions');
    await expect(
      page.getByRole('heading', { name: 'View Transitions' }),
    ).toBeVisible();
    // Nothing was on screen before the first page: it is a plain swap.
    expect(await viewTransitions(page)).toEqual([]);

    await page.locator('a[href="/view-transitions/aurora"]').click();
    await expect(page.getByRole('heading', { name: 'Aurora' })).toBeVisible({
      timeout: 4500,
    });
    await expect
      .poll(async () => (await viewTransitions(page)).includes('pending'))
      .toBe(false);
    const toDetail = await viewTransitions(page);
    expect(toDetail.length).toBeGreaterThan(0);
    // The artwork clicked in the gallery morphs into the one of the detail.
    expect(
      toDetail.some(
        (transition) =>
          Array.isArray(transition) &&
          transition.includes('::view-transition-group(photo-aurora)'),
      ),
    ).toBe(true);

    await page.goBack();
    await expect(
      page.getByRole('heading', { name: 'View Transitions' }),
    ).toBeVisible();
    await expect
      .poll(async () => {
        const transitions = await viewTransitions(page);
        return (
          transitions.length > toDetail.length &&
          animated(transitions[transitions.length - 1])
        );
      })
      .toBe(true);
  });
});

test.describe('outlet-driven view transitions under prefers-reduced-motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('swaps the pages without asking the browser for a transition', async ({
    page,
  }) => {
    await recordViewTransitions(page);
    await page.goto('/view-transitions');
    await page.locator('a[href="/view-transitions/aurora"]').click();
    await expect(page.getByRole('heading', { name: 'Aurora' })).toBeVisible({
      timeout: 4500,
    });

    expect(await viewTransitions(page)).toEqual([]);
  });
});
