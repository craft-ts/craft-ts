import {
  abstract,
  craftAppConfig,
  craftMethod,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  state,
  withProviders,
  type ComponentDepsOf,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { bootstrapCraft } from './bootstrap';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { forNode } from './for-node';
import { div, input, li, ul } from './hyperscript';

// What an input reads for its attributes, or when its events fire, is resolved
// inside the component: the application has to provide it, as for a button.

const { OpenProduct, provideOpenProduct } = craftService(
  { name: 'OpenProduct', providedIn: 'abstract' },
  abstract<(productId: string) => string>(),
);
const { Search } = craftService(
  { name: 'Search', providedIn: 'toProvide' },
  function* () {
    yield* state('query', '', function* ({ set }) {
      yield* craftMethod('write', (value: string) => set(value));
    });
  },
);

const Event = craftComponent('Event', () =>
  div([
    input({
      type: 'search',
      input: function* (event) {
        (yield* OpenProduct())(event.currentTarget.value);
      },
    }),
  ]),
);
const Attribute = craftComponent('Attribute', () =>
  input({
    value: function* () {
      return (yield* OpenProduct())('p1');
    },
  }),
);
const Named = craftComponent('Named', () =>
  div([
    input('product', {
      type: 'checkbox',
      change: function* (event) {
        (yield* OpenProduct())(String(event.currentTarget.checked));
      },
    }),
  ]),
);
const LoopRow = craftComponent('LoopRow', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li([
        input({
          type: 'checkbox',
          change: function* () {
            (yield* OpenProduct())((yield* row()).id);
          },
        }),
      ]),
    ),
  ),
);
type NeedsOf<Component> =
  ComponentDepsOf<Component> extends { readonly missingProvider: infer Missing }
    ? keyof Missing
    : never;

const App = craftComponent('App', () => div([CraftRouterOutlet()]));

function app<const Routes extends readonly CraftCompiledRoute[]>(
  routes: Routes,
) {
  return craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(App),
      provideCraftRouter(routes),
    ]),
  );
}

type Missing<Path extends string> =
  `Missing provider for the OpenProduct service in path: "${Path}"`;

describe('an input keeps what it needs', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('event', { ...loadCraftComponent(async () => Event) }),
      craftRoute('attribute', { ...loadCraftComponent(async () => Attribute) }),
      craftRoute('named', { ...loadCraftComponent(async () => Named) }),
      craftRoute('loop-row', { ...loadCraftComponent(async () => LoopRow) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<'event' | 'attribute' | 'named' | 'loop-row'>
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('event', {
        ...loadCraftComponent(async () => Event),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('attribute', {
        ...loadCraftComponent(async () => Attribute),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('named', {
        ...loadCraftComponent(async () => Named),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('loop-row', {
        ...loadCraftComponent(async () => LoopRow),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('adds up over the attributes and the events, shortcuts included', () => {
    const _Both = craftComponent('Both', () =>
      input('query', {
        value: Search.query,
        input: function* (event) {
          yield* Search.query.write(event.currentTarget.value);
        },
        keydown: function* (event) {
          (yield* OpenProduct())(event.key);
        },
      }),
    );
    expectTypeOf<NeedsOf<typeof _Both>>().toEqualTypeOf<
      'OpenProduct' | 'Search'
    >();
  });

  it('leaves the component without needs when it reads no service', () => {
    const _Plain = craftComponent('Plain', function* () {
      const query = yield* state('query', '');
      return div([
        input(),
        input(null),
        input('alone'),
        input({ type: 'text', placeholder: 'Name', value: query }),
        input('query', { value: query, input: () => undefined }),
      ]);
    });
    expectTypeOf<NeedsOf<typeof _Plain>>().toBeNever();
  });
});

describe('an input still follows its type', () => {
  it('types the events from the input it sits on', () => {
    input({
      type: 'checkbox',
      change: (event) => {
        expectTypeOf(event.currentTarget.checked).toEqualTypeOf<boolean>();
        // @ts-expect-error a checkbox holds no files
        void event.currentTarget.files;
      },
    });
    input('attachment', {
      type: 'file',
      change: (event) => {
        expectTypeOf(event.currentTarget.files).toEqualTypeOf<FileList>();
      },
    });
    input({
      input: (event) => {
        expectTypeOf(event.currentTarget.value).toEqualTypeOf<string>();
        // @ts-expect-error a text input is not checked
        void event.currentTarget.checked;
      },
    });
    input({
      type: 'number',
      onInput: (event) => {
        expectTypeOf(event.currentTarget.valueAsNumber).toEqualTypeOf<number>();
      },
    });
  });

  it('refuses the attributes the input does not have', () => {
    // @ts-expect-error unknown attribute
    input({ placehodler: 'Name' });
    // @ts-expect-error unknown attribute on a named input
    input('name', { placehodler: 'Name' });
    // @ts-expect-error unknown attribute beside a known one
    input({ type: 'text', placeholder: 'Name', plop: 1 });
    // @ts-expect-error a text input is not checked
    input({ type: 'text', checked: true });
    // @ts-expect-error a text input is not checked, named or not
    input('name', { type: 'text', checked: true });
    // @ts-expect-error a class is not a number
    input({ class: 12 });
    input({ 'data-testid': 'name', 'aria-label': 'Name', class: 'field' });
    input('name', { 'data-testid': 'name', attrs: { name: 'name' } });
  });
});
