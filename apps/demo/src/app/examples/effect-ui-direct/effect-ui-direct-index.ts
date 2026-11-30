/**
 * The map of the Effect UI examples, rewritten a second time so that no step
 * is written by hand when a primitive already performs it. Compare with
 * `../effect-ui/`: try composition, cart and routing side by side.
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
  | 'effect-ui-direct/counter'
  | 'effect-ui-direct/counters'
  | 'effect-ui-direct/composition'
  | 'effect-ui-direct/posts'
  | 'effect-ui-direct/cart'
  | 'effect-ui-direct/uploads'
  | 'effect-ui-direct/file-preview'
  | 'effect-ui-direct/snake'
  | 'effect-ui-direct/canvas-art'
  | 'effect-ui-direct/auth'
  | 'effect-ui-direct/people';

type Entry = {
  readonly to: ExamplePath;
  readonly title: string;
  readonly effectUi: string;
  readonly craft: string;
};

const EXAMPLES: readonly Entry[] = [
  {
    to: 'effect-ui-direct/counter',
    title: 'Counter with delayed reset and auto-count',
    effectUi:
      'Five Messages, a DelayReset Command and a tick Subscription',
    craft:
      'named transitions; an asyncProcess that only waits; count reacting to it and to an interval',
  },
  {
    to: 'effect-ui-direct/counters',
    title: 'Counters',
    effectUi: 'Keyed child Components, each with its own Model',
    craft: 'a row that reads its input and owns only its count',
  },
  {
    to: 'effect-ui-direct/composition',
    title: 'Composing components',
    effectUi: 'A child rendered from the parent view, props down',
    craft: 'an input read by the template, ifNode',
  },
  {
    to: 'effect-ui-direct/posts',
    title: 'Posts',
    effectUi: 'A Query.Service with a debounce and a stale time',
    craft: 'one query whose loader starts by waiting',
  },
  {
    to: 'effect-ui-direct/cart',
    title: 'Shop',
    effectUi: 'A Provider sharing part of its Model at any depth',
    craft: 'a provided cart; products need no service',
  },
  {
    to: 'effect-ui-direct/uploads',
    title: 'File uploads',
    effectUi: 'Commands grouped by id, interrupted one by one or all',
    craft: 'a query per upload: cancelLoading, reload, a source$',
  },
  {
    to: 'effect-ui-direct/file-preview',
    title: 'File preview',
    effectUi: 'A tagged-union Model and an interruptible ReadFile Command',
    craft: 'the file as state, an asyncProcess with cancellation, matchNode',
  },
  {
    to: 'effect-ui-direct/snake',
    title: 'Snake',
    effectUi: 'Subscriptions for the game clock and the shortcuts',
    craft: 'on$ over streams, insertDeepYieldable for the score',
  },
  {
    to: 'effect-ui-direct/canvas-art',
    title: 'Canvas art',
    effectUi: 'Canvas shapes, an animation frame subscription, Random',
    craft: 'state, a clock stream, cssVars and the random runtime',
  },
  {
    to: 'effect-ui-direct/auth',
    title: 'Auth',
    effectUi: 'A route model re-guarded on every change, a SessionStore',
    craft: 'a session state that reacts to sign-in, live guards',
  },
  {
    to: 'effect-ui-direct/people',
    title: 'Routing',
    effectUi: 'Schema-typed search and path params, patchSearch',
    craft: 'queryParams, pathParams, a history that follows the URL',
  },
];

const DirectUiIndex = craftComponent('DirectUiIndex', {}, () =>
  section({ class: example.page, 'data-testid': 'direct-index' }, [
    heading({ class: example.title }, 'Effect UI, the direct way'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'The examples of ui.effect.website, rewritten with Craft. Effect UI states every transition as a Message handled by one update function; Craft names the state and exposes its transitions as methods, derives what can be derived and yields what it does not own.',
    ),
    ul(
      { class: example.list },
      forNode(EXAMPLES, { track: (entry) => entry.to }, (entry) =>
        article({ class: example.item }, div({ class: example.stack }, [
          a('direct-example', { class: example.itemTitle, href: '/effect-ui-direct' }, [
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

export default DirectUiIndex;
