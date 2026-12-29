import {
  abstract,
  craftAppConfig,
  craftException,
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
import { catchNode } from './catch-node';
import { craftComponent } from './component';
import { catchTag } from './composition';
import { CraftRouterOutlet } from './craft-router-outlet';
import { forNode } from './for-node';
import { button, div, li, p, ul } from './hyperscript';

// A fallback is built inside the component it protects: what it reads has to be
// provided, even though it only shows once the exception is raised.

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

const denied = craftException({ _tag: 'NO_ACCESS' });
const { Access, provideAccess } = craftService(
  { name: 'Access', providedIn: 'abstract' },
  abstract<string | typeof denied>(),
);
const { Guard, provideGuard } = craftService(
  { name: 'Guard', providedIn: 'toProvide' },
  function* () {
    yield* Access();
  },
);
const guarded = () => [provideAccess(() => denied), provideGuard()] as const;

const Risky = craftComponent('Risky', function* () {
  yield* Guard();
  return p('Allowed');
}).pipe(withProviders(guarded));
const LabelledRisky = craftComponent('LabelledRisky', function* () {
  yield* Guard();
  return p(Label.text);
}).pipe(withProviders(guarded));

const Node = craftComponent('Node', () =>
  div([Risky().pipe(catchNode.exhaustive({ NO_ACCESS: () => p(source) }))]),
);
const Rendered = craftComponent('Rendered', () =>
  div([
    Risky().pipe(
      catchNode.exhaustive({
        NO_ACCESS: {
          showSource: false,
          render: () => [p('Refused'), button({ click: source })],
        },
      }),
    ),
  ]),
);
const Whole = Risky.pipe(catchNode.exhaustive({ NO_ACCESS: () => p(source) }));
const Tagged = Risky.pipe(
  catchTag.exhaustive({
    NO_ACCESS: function* () {
      (yield* OpenProduct())('p1');
    },
  }),
);
const LoopRow = craftComponent('LoopRow', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li([
        Risky().pipe(
          catchNode.exhaustive({
            NO_ACCESS: () =>
              p(function* () {
                return (yield* OpenProduct())((yield* row()).id);
              }),
          }),
        ),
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

describe('a fallback keeps what it needs', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('node', { ...loadCraftComponent(async () => Node) }),
      craftRoute('rendered', { ...loadCraftComponent(async () => Rendered) }),
      craftRoute('whole', { ...loadCraftComponent(async () => Whole) }),
      craftRoute('tagged', { ...loadCraftComponent(async () => Tagged) }),
      craftRoute('loop-row', { ...loadCraftComponent(async () => LoopRow) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<'node' | 'rendered' | 'whole' | 'tagged' | 'loop-row'>
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('node', {
        ...loadCraftComponent(async () => Node),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('rendered', {
        ...loadCraftComponent(async () => Rendered),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('whole', {
        ...loadCraftComponent(async () => Whole),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('tagged', {
        ...loadCraftComponent(async () => Tagged),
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

  it('adds up with what the protected part needs', () => {
    const _Node = craftComponent('Node', () =>
      LabelledRisky().pipe(
        catchNode.exhaustive({ NO_ACCESS: () => p(source) }),
      ),
    );
    const _Whole = LabelledRisky.pipe(
      catchNode.exhaustive({ NO_ACCESS: () => p(source) }),
    );
    const _Tagged = LabelledRisky.pipe(
      catchTag.exhaustive({
        NO_ACCESS: function* () {
          yield* OpenProduct();
        },
      }),
    );
    type Both = 'OpenProduct' | 'Label';
    expectTypeOf<NeedsOf<typeof _Node>>().toEqualTypeOf<Both>();
    expectTypeOf<NeedsOf<typeof _Whole>>().toEqualTypeOf<Both>();
    expectTypeOf<NeedsOf<typeof _Tagged>>().toEqualTypeOf<Both>();
  });

  it('accepts what the component provides beside its fallback', () => {
    const _Provided = LabelledRisky.pipe(
      withProviders(() => [provideOpenProduct(() => (id) => id)]),
      catchNode.exhaustive({ NO_ACCESS: () => p(source) }),
    );
    expectTypeOf<NeedsOf<typeof _Provided>>().toEqualTypeOf<'Label'>();
  });

  it('leaves the needs alone when it reads no service', () => {
    const _Node = craftComponent('Node', () =>
      Risky().pipe(catchNode.exhaustive({ NO_ACCESS: () => p('Refused') })),
    );
    const _Whole = LabelledRisky.pipe(
      catchNode.exhaustive({ NO_ACCESS: ({ _tag }) => p(_tag) }),
    );
    const _Tagged = LabelledRisky.pipe(
      catchTag.exhaustive({
        NO_ACCESS: function* () {
          return;
        },
      }),
    );
    expectTypeOf<NeedsOf<typeof _Node>>().toBeNever();
    expectTypeOf<NeedsOf<typeof _Whole>>().toEqualTypeOf<'Label'>();
    expectTypeOf<NeedsOf<typeof _Tagged>>().toEqualTypeOf<'Label'>();
  });
});
