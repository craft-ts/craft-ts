import {
  craftAppConfig,
  craftExpose,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  state,
  withProviders,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { bootstrapCraft } from './bootstrap';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { forNode } from './for-node';
import { div, h1, p, section } from './hyperscript';
import { ifNode } from './if-node';
import { content, renderContent } from './project';
import type { CraftNodeChildren } from './render/vnode';
import type { ContentSlot, Input } from './types';

// A layout frames content it does not own. Written as a component with a
// `ContentSlot`, it keeps the services that content reads: the call that starts
// the application refuses a page whose provider was removed.

const { Cart, provideCart } = craftService(
  { name: 'cart', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('value', 1);
    yield* state('open', true);
    yield* state('rows', [{ id: 1 }]);
  },
);

const App = craftComponent('App', () => div([CraftRouterOutlet()]));

const PageLayout = craftComponent(
  'PageLayout',
  (inputs: { readonly heading: Input<string>; readonly body: ContentSlot }) =>
    section([h1(inputs.heading), renderContent(inputs.body)]),
);

const Single = craftComponent('Single', () =>
  PageLayout({ heading: 'Cart', body: content(() => p(Cart.value)) }),
);
const List = craftComponent('List', () =>
  PageLayout({
    heading: 'Cart',
    body: content(() => [p('Total'), p(Cart.value)]),
  }),
);
const Nested = craftComponent('Nested', () =>
  PageLayout({
    heading: 'Cart',
    body: content(() => [p('Total'), div([section([p(Cart.value)])])]),
  }),
);
const Condition = craftComponent('Condition', () =>
  PageLayout({
    heading: 'Cart',
    body: content(() => ifNode(Cart.open, () => p('Open'))),
  }),
);
const Loop = craftComponent('Loop', () =>
  PageLayout({
    heading: 'Cart',
    body: content(() =>
      forNode(Cart.rows, { track: (row) => row.id }, () => p('Row')),
    ),
  }),
);
const LoopItem = craftComponent('LoopItem', () =>
  PageLayout({
    heading: 'Cart',
    body: content(() =>
      forNode([{ id: 1 }], { track: (row) => row.id }, () => p(Cart.value)),
    ),
  }),
);
const TwoLayouts = craftComponent('TwoLayouts', () =>
  PageLayout({
    heading: 'Shop',
    body: content(() =>
      PageLayout({ heading: 'Cart', body: content(() => p(Cart.value)) }),
    ),
  }),
);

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

const withCart = withProviders(() => [provideCart()]);

type MissingCart<Path extends string> =
  `Missing provider for the cart service in path: "${Path}". Fix: withProviders(() => [provideCart()])`;

describe('a layout component keeps what its content needs', () => {
  it('refuses every page when the provider is removed', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('single', { ...loadCraftComponent(async () => Single) }),
      craftRoute('list', { ...loadCraftComponent(async () => List) }),
      craftRoute('nested', { ...loadCraftComponent(async () => Nested) }),
      craftRoute('condition', { ...loadCraftComponent(async () => Condition) }),
      craftRoute('loop', { ...loadCraftComponent(async () => Loop) }),
      craftRoute('loop-item', { ...loadCraftComponent(async () => LoopItem) }),
      craftRoute('two', { ...loadCraftComponent(async () => TwoLayouts) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<
        | 'single'
        | 'list'
        | 'nested'
        | 'condition'
        | 'loop'
        | 'loop-item'
        | 'two'
      >
    >();
    // @ts-expect-error nobody provides the cart
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page when the provider is there', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('single', {
        ...loadCraftComponent(async () => Single.pipe(withCart)),
      }),
      craftRoute('list', {
        ...loadCraftComponent(async () => List.pipe(withCart)),
      }),
      craftRoute('nested', {
        ...loadCraftComponent(async () => Nested.pipe(withCart)),
      }),
      craftRoute('condition', {
        ...loadCraftComponent(async () => Condition.pipe(withCart)),
      }),
      craftRoute('loop', {
        ...loadCraftComponent(async () => Loop.pipe(withCart)),
      }),
      craftRoute('loop-item', {
        ...loadCraftComponent(async () => LoopItem.pipe(withCart)),
      }),
      craftRoute('two', {
        ...loadCraftComponent(async () => TwoLayouts.pipe(withCart)),
      }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    const start = () => bootstrapCraft({ config });
    void start;
  });
});

describe('a plain function erases what its content needs', () => {
  // Why `craft-ts/require-craft-component-for-exported-node-factory` refuses
  // this shape: the annotation is all TypeScript keeps of the argument.
  const pageLayout = (heading: string, body: CraftNodeChildren) =>
    section([h1(heading), body]);

  it('does not see the missing provider', () => {
    const Erased = craftComponent('Erased', () =>
      pageLayout('Cart', p(Cart.value)),
    );
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('erased', { ...loadCraftComponent(async () => Erased) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
  });
});
