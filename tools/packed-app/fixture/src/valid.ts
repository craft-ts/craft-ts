import {
  button,
  craftComponent,
  div,
  forNode,
  input,
  li,
  p,
  ul,
} from '@craft-ts/component';
import {
  craftMethod,
  craftService,
  isCraftDevMode,
  state,
  withProviders,
  type StandardSchemaV1,
} from '@craft-ts/core';

const positive: StandardSchemaV1<number, number> = {
  '~standard': {
    version: 1,
    vendor: 'fixture',
    validate: (value) =>
      typeof value === 'number' && value >= 0
        ? { value }
        : { issues: [{ message: 'not a positive number' }] },
  },
};

const { Page, providePage } = craftService(
  { name: 'page', providedIn: 'toProvide' },
  function* () {
    yield* state('count', { $self: 1, schema: positive }, function* ({ set }) {
      yield* craftMethod('enter', (text: string) => set(Number(text)));
    });
    // What the user typed last, accepted or not: shows the entry was handled.
    yield* state('typed', '', function* ({ set }) {
      yield* craftMethod('record', (text: string) => set(text));
    });
    yield* state('rows', [1, 2, 3, 4], function* ({ set }) {
      yield* craftMethod('reorder', () => set([4, 2, 1, 5]));
    });
  },
);

export const App = craftComponent('app', function* () {
  const page = yield* Page();
  return div([
    p({ id: 'dev' }, String(isCraftDevMode())),
    p({ id: 'count' }, function* () {
      return String(yield* page.count());
    }),
    p({ id: 'typed' }, function* () {
      return yield* page.typed();
    }),
    input({
      id: 'entry',
      type: 'text',
      input: function* (event) {
        const text = event.currentTarget.value;
        yield* page.count.enter(text);
        yield* page.typed.record(text);
      },
    }),
    button(
      { id: 'reorder', type: 'button', click: page.rows.reorder },
      'reorder',
    ),
    ul(
      forNode(page.rows, { track: (row) => row }, (row) =>
        li(function* () {
          return String(yield* row());
        }),
      ),
    ),
  ]);
}).pipe(withProviders(() => [providePage()]));
