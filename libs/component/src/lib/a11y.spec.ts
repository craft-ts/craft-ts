import { withProviders, craftService, craftExpose } from '@craft-ts/core';
// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  craftComponent,
  div,
  heading,
  headingRoot,
  headingSection,
  liveRegion,
  skipLink,
} from '../index';
import type { CraftNodeChildrenHeadingNeed } from './render/vnode';
import { renderCraftComponent } from './testing';
import { registeredClasses } from '@craft-ts/style';
import { craftSkipLink } from './craft-defaults.style';

/** A sheet class's declarations, as `conditions property: value` lines. */
const declarationsOf = (className: string): string[] =>
  (
    registeredClasses().find((entry) => entry.className === className)?.rules ??
    []
  ).map(
    (rule) =>
      `${rule.conditions.map((point) => `${point.axis}:${point.point}`).join('|')}${rule.pseudoElement ? `::${rule.pseudoElement}` : ''} ${rule.property}: ${rule.value}`,
  );

function host(): HTMLElement {
  const element = document.createElement('div');
  document.body.append(element);
  return element;
}

describe('heading outline', () => {
  it('renders h1 at the default route level', async () => {
    const { HeadingPageTitleView, provideHeadingPageTitleView } = craftService(
      { name: 'headingPageTitleView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const root = craftComponent('headingPageTitle', function* () {
      yield* HeadingPageTitleView();
      return heading('Liste des tâches');
    }).pipe(withProviders(() => [provideHeadingPageTitleView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    expect(element.querySelector('h1')?.textContent).toBe('Liste des tâches');
  });

  it('renders a title given as a reader, as other tags do', async () => {
    const { HeadingReaderTexts, provideHeadingReaderTexts } = craftService(
      { name: 'headingReaderTexts', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose(
          'translate',
          (key: string) =>
            function* () {
              return `text:${key}`;
            },
        );
      },
    );
    const root = craftComponent('headingReader', () =>
      div([heading(HeadingReaderTexts.translate('k'))]),
    ).pipe(withProviders(() => [provideHeadingReaderTexts()]));
    const { nativeElement, destroy } = await renderCraftComponent(root);
    expect(nativeElement.querySelector('h1')?.textContent).toBe('text:k');
    destroy();
  });

  it('increments the rank inside headingSection', async () => {
    const { HeadingNestedSectionsView, provideHeadingNestedSectionsView } =
      craftService(
        { name: 'headingNestedSectionsView', providedIn: 'toProvide' },
        function* () {
          // Nothing to expose.
        },
      );

    const root = craftComponent('headingNestedSections', function* () {
      yield* HeadingNestedSectionsView();
      return headingSection([
        heading('Page'),
        headingSection([heading('Section')]),
      ]);
    }).pipe(withProviders(() => [provideHeadingNestedSectionsView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    expect(element.querySelector('h2')?.textContent).toBe('Page');
    expect(element.querySelector('h3')?.textContent).toBe('Section');
  });

  it('clamps at h6', async () => {
    const { DeepView, provideDeepView } = craftService(
      { name: 'deepView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const root = craftComponent('deep', function* () {
      yield* DeepView();
      return headingSection(
        headingSection(
          headingSection(
            headingSection(headingSection(headingSection(heading('Deep')))),
          ),
        ),
      );
    }).pipe(withProviders(() => [provideDeepView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    expect(element.querySelector('h6')?.textContent).toBe('Deep');
    expect(element.querySelector('h7')).toBeNull();
  });

  it('bubbles heading need until headingSection absorbs it', async () => {
    const exposed = heading('Title');
    expectTypeOf<
      CraftNodeChildrenHeadingNeed<typeof exposed>
    >().toEqualTypeOf<'heading'>();

    const covered = headingSection([heading('Title')]);
    expectTypeOf<CraftNodeChildrenHeadingNeed<typeof covered>>().toBeNever();

    const throughLayout = div([heading('Title')]);
    expectTypeOf<
      CraftNodeChildrenHeadingNeed<typeof throughLayout>
    >().toEqualTypeOf<'heading'>();
  });

  it('resets the outline at headingRoot', async () => {
    const { HeadingRootPageView, provideHeadingRootPageView } = craftService(
      { name: 'headingRootPageView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const root = craftComponent('headingRootPage', function* () {
      yield* HeadingRootPageView();
      return headingSection([
        heading('Page'),
        headingRoot([heading('Dialog-like root')]),
      ]);
    }).pipe(withProviders(() => [provideHeadingRootPageView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    expect(element.querySelector('h2')?.textContent).toBe('Page');
    expect(element.querySelector('h1')?.textContent).toBe('Dialog-like root');
  });

  it('lets a child expose heading() and requires the parent to wrap it', async () => {
    const { HeadingNeedCardView, provideHeadingNeedCardView } = craftService(
      { name: 'headingNeedCardView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const card = craftComponent('headingNeedCard', function* () {
      yield* HeadingNeedCardView();
      return heading('Card');
    }).pipe(withProviders(() => [provideHeadingNeedCardView()]));
    const exposed = card();
    expectTypeOf<
      CraftNodeChildrenHeadingNeed<typeof exposed>
    >().toEqualTypeOf<'heading-from-child'>();

    const wrapped = headingSection([card()]);
    expectTypeOf<CraftNodeChildrenHeadingNeed<typeof wrapped>>().toBeNever();

    const { HeadingNeedParentOkView, provideHeadingNeedParentOkView } =
      craftService(
        { name: 'headingNeedParentOkView', providedIn: 'toProvide' },
        function* () {
          // Nothing to expose.
        },
      );

    craftComponent('headingNeedParentOk', function* () {
      yield* HeadingNeedParentOkView();
      return headingSection([card()]);
    }).pipe(withProviders(() => [provideHeadingNeedParentOkView()]));

    craftComponent(
      'headingNeedParentBad',
      // @ts-expect-error parent must wrap the child heading in headingSection
      () => card(),
    );
  });
});

describe('liveRegion', () => {
  it('renders a polite status region by default', async () => {
    const { ToastView, provideToastView } = craftService(
      { name: 'toastView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const root = craftComponent('toast', function* () {
      yield* ToastView();
      return liveRegion('Copied');
    }).pipe(withProviders(() => [provideToastView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    const region = element.querySelector('[aria-live]');
    expect(region?.getAttribute('aria-live')).toBe('polite');
    expect(region?.getAttribute('role')).toBe('status');
    expect(region?.textContent).toBe('Copied');
  });
});

describe('liveRegion persistence', () => {
  it('stays mounted when the announced text is empty', async () => {
    const { LiveRegionEmptyView, provideLiveRegionEmptyView } = craftService(
      { name: 'liveRegionEmptyView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const root = craftComponent('liveRegionEmpty', function* () {
      yield* LiveRegionEmptyView();
      return liveRegion({ label: 'Notifications' }, '');
    }).pipe(withProviders(() => [provideLiveRegionEmptyView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    const region = element.querySelector('[aria-live]');
    expect(region).not.toBeNull();
    expect(region?.getAttribute('role')).toBe('region');
    expect(region?.getAttribute('aria-label')).toBe('Notifications');
    expect(region?.textContent).toBe('');
  });
});

describe('skipLink', () => {
  it('points at main with a visible-on-focus class', async () => {
    const { SkipLinkShellView, provideSkipLinkShellView } = craftService(
      { name: 'skipLinkShellView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const root = craftComponent('skipLinkShell', function* () {
      yield* SkipLinkShellView();
      return skipLink('main', 'Aller au contenu');
    }).pipe(withProviders(() => [provideSkipLinkShellView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    const link = element.querySelector('a[href="#main"]');
    expect(link?.className).toBe(craftSkipLink.link);
    expect(link?.textContent).toBe('Aller au contenu');
    // Off-screen at rest, in the corner once focused.
    expect(declarationsOf(craftSkipLink.link)).toContain(
      'interaction.focus:active left: 1rem',
    );
  });
});
