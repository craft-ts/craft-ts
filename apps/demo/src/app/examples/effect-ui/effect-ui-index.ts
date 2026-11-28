/**
 * The map of the Effect UI examples. Each line names the example, the idea
 * Effect UI uses for it, and the Craft primitive that carries it here.
 */
import {
  a,
  article,
  craftComponent,
  div,
  forNode,
  heading,
  p,
  section,
  span,
  ul,
} from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { example } from '../shared/example.style';

type ExamplePath =
  | 'effect-ui/counter'
  | 'effect-ui/counters'
  | 'effect-ui/composition'
  | 'effect-ui/posts'
  | 'effect-ui/cart'
  | 'effect-ui/uploads'
  | 'effect-ui/file-preview'
  | 'effect-ui/snake'
  | 'effect-ui/canvas-art'
  | 'effect-ui/auth'
  | 'effect-ui/people';

type Entry = {
  readonly to: ExamplePath;
  readonly title: string;
  readonly effectUi: string;
  readonly craft: string;
};

const EXAMPLES: readonly Entry[] = [
  {
    to: 'effect-ui/counter',
    title: 'Counter',
    effectUi: 'A Model, three Messages and one update function',
    craft: 'state with named transitions',
  },
  {
    to: 'effect-ui/counters',
    title: 'Counters',
    effectUi: 'Keyed child Components, each with its own Model',
    craft: 'a toProvide service per row',
  },
  {
    to: 'effect-ui/composition',
    title: 'Composing components',
    effectUi: 'A child rendered from the parent view, props down',
    craft: 'component inputs and ifNode',
  },
  {
    to: 'effect-ui/posts',
    title: 'Posts',
    effectUi: 'A Query.Service with a debounce and a stale time',
    craft: 'asyncProcess for the debounce, query for the data',
  },
  {
    to: 'effect-ui/cart',
    title: 'Shop',
    effectUi: 'A Provider sharing part of its Model at any depth',
    craft: 'a service provided by the shop',
  },
  {
    to: 'effect-ui/uploads',
    title: 'File uploads',
    effectUi: 'Commands grouped by id, interrupted one by one or all',
    craft: 'a query per upload, cancelLoading and a source$',
  },
  {
    to: 'effect-ui/file-preview',
    title: 'File preview',
    effectUi: 'A tagged-union Model and an interruptible ReadFile Command',
    craft: 'asyncProcess, craftAwait and matchNode',
  },
  {
    to: 'effect-ui/snake',
    title: 'Snake',
    effectUi: 'Subscriptions for the game clock and the shortcuts',
    craft: 'on$ over interval and fromEvent streams',
  },
  {
    to: 'effect-ui/canvas-art',
    title: 'Canvas art',
    effectUi: 'Canvas shapes, an animation frame subscription, Random',
    craft: 'state, a clock stream, cssVars and the random runtime',
  },
  {
    to: 'effect-ui/auth',
    title: 'Auth',
    effectUi: 'A route model re-guarded on every change, a SessionStore',
    craft: 'a session service, canActivate and a form',
  },
  {
    to: 'effect-ui/people',
    title: 'Routing',
    effectUi: 'Schema-typed search and path params, patchSearch',
    craft: 'queryParams and pathParams',
  },
];

const EffectUiIndex = craftComponent('EffectUiIndex', {}, () =>
  section({ class: example.page, 'data-testid': 'effect-ui-index' }, [
    heading({ class: example.title }, 'Effect UI, the Craft way'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'The examples of ui.effect.website, rewritten with Craft. Effect UI states every transition as a Message handled by one update function; Craft names the state and exposes its transitions as methods, derives what can be derived and yields what it does not own.',
    ),
    ul(
      { class: example.list },
      forNode(EXAMPLES, { track: (entry) => entry.to }, (entry) =>
        article({ class: example.item }, div({ class: example.stack }, [
          a('example', { class: example.itemTitle, href: '/effect-ui' }, [
            function* () {
              return (yield* entry()).title;
            },
          ]).pipe(
            CraftRouterLink(function* () {
              return { to: (yield* entry()).to };
            }),
          ),
          span({ class: example.hint }, function* () {
            return `Effect UI: ${(yield* entry()).effectUi}`;
          }),
          span({ class: example.hint }, function* () {
            return `Craft: ${(yield* entry()).craft}`;
          }),
        ])),
      ),
    ),
  ]),
);

export default EffectUiIndex;
