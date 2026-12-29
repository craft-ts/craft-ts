/* oxlint-disable craft-ts/no-type-assertions-in-craft-code --
   The design system's Output inputs (`press`, `toggle`, `edit`) take a handler
   branded as an output; a gallery that only shows the states passes a no-op,
   which TypeScript cannot brand without a cast. */
import {
  button,
  content,
  craftComponent,
  div,
  forNode,
  heading,
  headingSection,
  p,
  span,
} from '@craft-ts/component';
import { withProviders } from '@craft-ts/core';
import { example } from '../shared/example.style';
import { GalleryGroup, GalleryStackedGroup } from './herbier-gallery-group';
import { gallery } from './herbier-gallery.style';
import {
  DocBadge,
  DocButton,
  DocIconButton,
  type ButtonVariant,
  DocCallout,
  DocCode,
  type CodeLine,
  DocField,
  DocIcon,
  ICON_NAMES,
  DocMenu,
  DocTooltip,
  DocSwitch,
  DocTabs,
  DocToastQueue,
  DocToastRegion,
  provideDocToastQueue,
} from '@craft-ts/ui';
import { buttonUi } from '@craft-ts/ui/style';

const read = <T>(value: T) =>
  function* () {
    return value;
  };

const noop = (() => undefined) as never;

const VARIANTS: readonly ButtonVariant[] = [
  'primary',
  'tonal',
  'secondary',
  'danger',
  'link',
];

const TONES = ['info', 'tip', 'important', 'warning', 'danger'] as const;

const TOASTS = [
  { tone: 'tip', label: 'Push a tip', message: 'Saved to the herbarium.' },
  { tone: 'danger', label: 'Push a danger', message: 'The save failed.' },
] as const;

const SNIPPET: readonly CodeLine[] = [
  {
    tokens: [
      { text: 'const ', kind: 'keyword' },
      { text: 'count', kind: 'function' },
      { text: ' = ', kind: 'punctuation' },
      { text: 'yield* ', kind: 'keyword' },
      { text: 'state', kind: 'function' },
      { text: '(', kind: 'punctuation' },
      { text: "'count'", kind: 'string' },
      { text: ', ', kind: 'punctuation' },
      { text: '0', kind: 'number' },
      { text: ');', kind: 'punctuation' },
    ],
  },
  {
    tokens: [
      { text: '// one state, everything derived from it', kind: 'comment' },
    ],
  },
];

/**
 * The Herbier design system, one of each: the components that live in
 * `src/app/herbier`, in the states the examples use them in. The examples
 * themselves read the same `theme` variables, so this page and the rest of the
 * demo change together with the mode and the season in the bar.
 */
export const HerbierGallery = craftComponent('HerbierGallery', function* () {
  return div({ class: example.page }, [
    heading({ class: example.title }, 'Herbier design system'),
    p(
      { class: example.text },
      'The components the examples are built with. Switch the season or the mode in the bar and every one of them follows.',
    ),
    headingSection([
      GalleryGroup({
        heading: 'Buttons',
        body: content(() => [
          ...VARIANTS.map((variant) =>
            DocButton({
              label: read(variant),
              variant: read(variant),
              disabled: read(false),
              loading: read(false),
              press: noop,
            }),
          ),
          DocButton({
            label: read('Saving'),
            variant: read('primary' as const),
            disabled: read(false),
            loading: read(true),
            press: noop,
          }),
          DocButton({
            label: read('Disabled'),
            variant: read('secondary' as const),
            disabled: read(true),
            loading: read(false),
            press: noop,
          }),
          DocIconButton({
            label: read('Copy'),
            icon: read('copy' as const),
            disabled: read(false),
            press: noop,
          }),
        ]),
      }),
      GalleryGroup({
        heading: 'Badges',
        body: content(() =>
          TONES.map((tone) =>
            DocBadge({ tone: read(tone), label: read(tone) }),
          ),
        ),
      }),
      GalleryGroup({
        heading: 'Callouts',
        body: content(() =>
          TONES.map((tone) =>
            DocCallout({
              tone: read(tone),
              caption: read(tone.toUpperCase()),
              body: content(() =>
                p('The dependency graph is visible to the compiler.'),
              ),
            }),
          ),
        ),
      }),
      GalleryGroup({
        heading: 'Fields',
        body: content(() => [
          DocField({
            label: read('Name'),
            fieldId: read('gallery-name'),
            value: read(''),
            placeholder: read('Ada Lovelace'),
            hint: read('As it appears on the card'),
            invalid: read(false),
            disabled: read(false),
            focusOnOpen: read(false),
            edit: noop,
          }),
          DocField({
            label: read('Invalid'),
            fieldId: read('gallery-invalid'),
            value: read('x'),
            placeholder: read(''),
            hint: read('This value was refused'),
            invalid: read(true),
            disabled: read(false),
            focusOnOpen: read(false),
            edit: noop,
          }),
          DocSwitch({
            label: read('Optimistic update'),
            controlId: read('gallery-switch'),
            on: read(true),
            disabled: read(false),
            toggle: noop,
          }),
        ]),
      }),
      GalleryStackedGroup({
        heading: 'Tabs and code',
        body: content(() => [
          DocTabs({
            group: read('gallery'),
            surface: read('page' as const),
            items: read([
              {
                id: 'a',
                label: 'State',
                render: () => p('A state is a signal.'),
              },
              {
                id: 'b',
                label: 'Query',
                render: () => p('A query loads server data.'),
              },
            ]),
          }),
          DocCode({
            lines: read(SNIPPET),
            filename: read('counter.ts'),
            language: read('ts'),
            numbered: read(true),
            firstLine: read(1),
          }),
        ]),
      }),
      GalleryGroup({
        heading: 'Menu and tooltip',
        body: content(() => [
          DocMenu({
            label: read('Packages'),
            menuId: read('gallery-menu'),
            items: read([
              {
                label: '@craft-ts/core',
                href: 'https://www.npmjs.com/package/@craft-ts/core',
                hint: '',
              },
              {
                label: '@craft-ts/style',
                href: 'https://www.npmjs.com/package/@craft-ts/style',
                hint: 'npm',
              },
            ]),
          }),
          DocTooltip({
            tip: read('Copy code'),
            tipId: read('gallery-tip'),
            body: content(() =>
              button(
                'galleryTip',
                {
                  class: buttonUi.root,
                  'data-variant': 'secondary',
                  type: 'button',
                  'aria-describedby': 'gallery-tip',
                },
                'Hover or focus me',
              ),
            ),
          }),
        ]),
      }),
      GalleryGroup({
        heading: 'Toasts',
        body: content(() => [
          forNode(TOASTS, { track: (toast) => toast.tone }, (toast) =>
            button(
              'pushToast',
              {
                class: buttonUi.root,
                'data-variant': 'secondary',
                type: 'button',
                click: function* () {
                  yield* (yield* DocToastQueue()).push(
                    (yield* toast()).tone,
                    (yield* toast()).message,
                  );
                },
              },
              function* () {
                return (yield* toast()).label;
              },
            ),
          ),
        ]),
      }),
      GalleryGroup({
        heading: 'Icons',
        body: content(() =>
          ICON_NAMES.map((name) =>
            span({ class: gallery.icon }, [
              DocIcon({ name: read(name), size: read('lg' as const) }),
              span({ class: example.hint }, name),
            ]),
          ),
        ),
      }),
    ]),
    DocToastRegion({}),
  ]);
}).pipe(withProviders(() => [provideDocToastQueue()]));
