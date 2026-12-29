// The pages of the browser tests, rendered by the server then hydrated by the
// browser. Both sides import this file; each one gets its own state.
import {
  provideCraftDebugReplayBridge,
  provideCraftDebugSessionCapture,
} from '@craft-ts/ai';
import {
  button,
  craftComponent,
  div,
  forNode,
  h,
  input,
  li,
  option,
  p,
  provideCraftRootComponent,
  select,
  span,
  table,
  td,
  textarea,
  tr,
  ul,
} from '@craft-ts/component';
import {
  copyText,
  mediaQuery,
  preferredColorScheme,
  provideCraftBrowser,
  windowSize,
} from '@craft-ts/browser';
import {
  CraftFieldDirective,
  craftComputed,
  craftGen,
  craftService,
  craftSignal,
  insertForm,
  insertFormAttributes,
  mutation,
  state,
  withProviders,
} from '@craft-ts/core';
import { ELEMENT_CASES } from './element-cases';
import { NOTE } from './values';

const text = craftSignal(NOTE);
const choice = craftSignal('b');
const cells = craftSignal<readonly number[]>([1, 2]);

const Markup = craftComponent('BrowserMarkup', function* () {
  return div([
    textarea({ id: 'note', value: () => text() }),
    select(
      { id: 'choice', value: () => choice() },
      ['a', 'b'].map((value) => option({ value }, value)),
    ),
    p({ id: 'styled', style: { backgroundColor: 'rgb(1, 2, 3)' } }, 'styled'),
    button({ id: 'insert', click: () => cells.set([1, 9, 2]) }, 'insert'),
    table([
      forNode(cells, { track: (value) => value }, (value) =>
        tr([
          td(function* () {
            return String(yield* value());
          }),
        ]),
      ),
    ]),
  ]);
});

const draft = craftSignal('a > b');

/** Elements whose content the parser reads as text, not as markup. */
const Texts = craftComponent('BrowserTexts', function* () {
  return div([
    textarea({ id: 'text-area' }, () => draft()),
    h('style', {}, [
      "#styled-child > b::after { content: '",
      () => draft(),
      "' }",
    ]),
    p({ id: 'styled-child' }, h('b', {}, 'styled')),
    button({ id: 'edit', click: () => draft.set('c > d') }, 'edit'),
  ]);
});

const name = craftSignal('server');
const comment = craftSignal('server');

const Early = craftComponent('BrowserEarly', function* () {
  return div([
    input({
      id: 'name',
      value: () => name(),
      input: (event) => name.set(event.currentTarget.value),
    }),
    span({ id: 'name-state' }, () => name()),
    textarea({
      id: 'comment',
      value: () => comment(),
      input: (event: Event & { currentTarget: HTMLTextAreaElement }) =>
        comment.set(event.currentTarget.value),
    }),
    span({ id: 'comment-state' }, () => comment()),
    div(
      { id: 'scroll', style: { height: '40px', overflow: 'auto' } },
      p({ style: { height: '400px' } }, 'long'),
    ),
  ]);
});

const rows = craftSignal<readonly number[]>([1, 2, 3, 4]);

const Rows = craftComponent('BrowserRows', function* () {
  return div([
    button({ id: 'move', click: () => rows.set([4, 1, 2, 3]) }, 'move'),
    ul([
      forNode(rows, { track: (value) => value }, (value) =>
        li([
          input({
            'data-row': function* () {
              return String(yield* value());
            },
          }),
        ]),
      ),
    ]),
  ]);
});

const amount = craftSignal(0);
const free = craftSignal('');

const { AmountForm, provideAmountForm } = craftService(
  { name: 'AmountForm', providedIn: 'toProvide' },
  function* () {
    yield* state('amount', 0, insertForm(insertFormAttributes(() => ({}))));
  },
);

const Numbers = craftComponent('BrowserNumbers', function* () {
  const form = yield* AmountForm();
  return div([
    input({
      id: 'bound',
      type: 'number',
      value: () => amount(),
      input: (event) => amount.set(Number(event.currentTarget.value)),
    }),
    span({ id: 'bound-state' }, () => String(amount())),
    // The witness: no binding writes to it.
    input({
      id: 'free',
      type: 'number',
      input: (event) => free.set(event.currentTarget.value),
    }),
    span({ id: 'free-state' }, () => free()),
    input('Amount', { id: 'field', type: 'number' }).pipe(
      CraftFieldDirective(form.amount.form),
    ),
    span({ id: 'field-state' }, function* () {
      return String(yield* form.amount.form.value());
    }),
    span({ id: 'field-type' }, function* () {
      return typeof (yield* form.amount.form.value());
    }),
  ]);
}).pipe(withProviders(() => [provideAmountForm()]));

const Media = craftComponent('BrowserMedia', function* () {
  const scheme = yield* preferredColorScheme('scheme', { server: 'light' });
  const isNarrow = yield* mediaQuery('isNarrow', '(max-width: 600px)', {
    server: false,
  });
  return div([
    p({ id: 'scheme' }, function* () {
      return yield* scheme();
    }),
    p({ id: 'narrow' }, function* () {
      return String(yield* isNarrow());
    }),
  ]);
});

const taps = craftSignal(0);

/** Recorded and replayed: the button gives the replay steps to move by. */
const Replayed = craftComponent('BrowserReplayed', function* () {
  const scheme = yield* preferredColorScheme('scheme', { server: 'light' });
  const isNarrow = yield* mediaQuery('isNarrow', '(max-width: 600px)', {
    server: false,
  });
  const size = yield* windowSize('size', {
    server: { width: 1280, height: 800 },
  });
  return div([
    p({ id: 'scheme' }, function* () {
      return yield* scheme();
    }),
    p({ id: 'narrow' }, function* () {
      return String(yield* isNarrow());
    }),
    p({ id: 'size' }, function* () {
      const { width, height } = yield* size();
      return `${width}x${height}`;
    }),
    button({ id: 'tap', click: () => taps.set(taps() + 1) }, function* () {
      return `tap ${taps()}`;
    }),
  ]);
});

const Copy = craftComponent('BrowserCopy', function* () {
  const copy = yield* mutation('copy', {
    method: (snippet: string) => ({ snippet }),
    loader: craftGen(function* ({ params }) {
      return yield* copyText(params.snippet);
    }),
  });
  const outcome = yield* craftComputed('outcome', function* () {
    const failure = (yield* copy.exceptions()).loader?._tag;
    return failure ?? (yield* copy.status());
  });
  return div([
    button(
      {
        id: 'copy',
        click: function* () {
          yield* copy.mutate('copied in a browser');
        },
      },
      'copy',
    ),
    p({ id: 'outcome' }, function* () {
      return yield* outcome();
    }),
  ]);
});

/**
 * Recording and replay, driven by the page that embeds the case. The browser
 * only: with the capture on the server, a primitive there throws
 * `SendContextSession is not provided`.
 */
const replayable = () => [
  ...(typeof window === 'undefined'
    ? []
    : [
        ...provideCraftDebugSessionCapture(),
        ...provideCraftDebugReplayBridge({ parentOrigins: [location.origin] }),
      ]),
  ...provideCraftBrowser(),
];

export const CASES = {
  ...ELEMENT_CASES,
  markup: () => ({ providers: [provideCraftRootComponent(Markup)] }),
  texts: () => ({ providers: [provideCraftRootComponent(Texts)] }),
  early: () => ({ providers: [provideCraftRootComponent(Early)] }),
  rows: () => ({ providers: [provideCraftRootComponent(Rows)] }),
  numbers: () => ({ providers: [provideCraftRootComponent(Numbers)] }),
  media: () => ({
    providers: [
      provideCraftRootComponent(Media),
      ...provideCraftBrowser(),
    ] as const,
  }),
  replayed: () => ({
    providers: [provideCraftRootComponent(Replayed), ...replayable()] as const,
  }),
  copy: () => ({
    providers: [provideCraftRootComponent(Copy), ...replayable()] as const,
  }),
} as const;

export type CaseName = keyof typeof CASES;

export const isCaseName = (value: string): value is CaseName =>
  Object.hasOwn(CASES, value);
