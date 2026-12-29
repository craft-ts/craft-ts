import {
  abstract,
  craftAppConfig,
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
import { craftDirective } from './directive';
import { forNode } from './for-node';
import { div, li, p, ul } from './hyperscript';

// What a directive adds to a template is rendered inside the component it is
// applied to: it has to find its services there.

const { OpenProduct, provideOpenProduct } = craftService(
  { name: 'OpenProduct', providedIn: 'abstract' },
  abstract<(productId: string) => string>(),
);
const { Label } = craftService(
  { name: 'Label', providedIn: 'toProvide' },
  function* () {
    yield* state('text', '');
  },
);

const source = function* () {
  return (yield* OpenProduct())('p1');
};

const withProduct = craftDirective(
  'withProduct',
  {},
  { template: () => () => [p(source)] },
);
const withLabel = craftDirective(
  'withLabel',
  {},
  { template: () => () => [p(Label.text)] },
);
const plain = craftDirective('plain', {}, { template: () => () => [p('x')] });

const Labelled = craftComponent('Labelled', () => p(Label.text));
const Empty = craftComponent('Empty', () => p('Empty'));

const Page = Empty.pipe(withProduct);
const Twice = Empty.pipe(withProduct).pipe(plain);
const Pair = Empty.pipe(plain, withProduct);
const LoopRow = craftComponent('LoopRow', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li([
        div([
          p(function* () {
            return (yield* row()).id;
          }),
        ]),
        Page(),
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

describe('a directive applied to a component keeps what it needs', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('page', { ...loadCraftComponent(async () => Page) }),
      craftRoute('twice', { ...loadCraftComponent(async () => Twice) }),
      craftRoute('pair', { ...loadCraftComponent(async () => Pair) }),
      craftRoute('loop-row', { ...loadCraftComponent(async () => LoopRow) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<'page' | 'twice' | 'pair' | 'loop-row'>
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('page', {
        ...loadCraftComponent(async () => Page),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('twice', {
        ...loadCraftComponent(async () => Twice),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('pair', {
        ...loadCraftComponent(async () => Pair),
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

  it('adds up with what the component needs', () => {
    const _Both = Labelled.pipe(withProduct);
    const _Chained = Empty.pipe(withProduct).pipe(withLabel);
    const _Pair = Empty.pipe(withProduct, withLabel);
    type Both = 'OpenProduct' | 'Label';
    expectTypeOf<NeedsOf<typeof _Both>>().toEqualTypeOf<Both>();
    expectTypeOf<NeedsOf<typeof _Chained>>().toEqualTypeOf<Both>();
    expectTypeOf<NeedsOf<typeof _Pair>>().toEqualTypeOf<Both>();
  });

  it('counts once when both need the same service', () => {
    const _Same = Labelled.pipe(withLabel);
    expectTypeOf<NeedsOf<typeof _Same>>().toEqualTypeOf<'Label'>();
  });

  it('accepts what the component provides beside the directive', () => {
    const _Provided = Labelled.pipe(
      withProviders(() => [provideOpenProduct(() => (id) => id)]),
      withProduct,
    );
    expectTypeOf<NeedsOf<typeof _Provided>>().toEqualTypeOf<'Label'>();
  });

  it('leaves the needs alone when it reads no service', () => {
    const _Plain = Empty.pipe(plain);
    const _Labelled = Labelled.pipe(plain);
    expectTypeOf<NeedsOf<typeof _Plain>>().toBeNever();
    expectTypeOf<NeedsOf<typeof _Labelled>>().toEqualTypeOf<'Label'>();
  });
});
