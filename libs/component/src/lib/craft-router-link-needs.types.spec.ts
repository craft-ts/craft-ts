import {
  abstract,
  craftAppConfig,
  craftRoute,
  craftRoutes,
  craftService,
  CraftRouterLink,
  provideCraftRouter,
  state,
  withProviders,
  type ComponentDepsOf,
  type CraftAppMissing,
  type CraftCompiledRoute,
  type CraftRouterLinkInput,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { bootstrapCraft } from './bootstrap';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { eventAction } from './event-action';
import { forNode } from './for-node';
import { a, div, li, section, ul } from './hyperscript';
import { ifNode } from './if-node';
import { sealComponent } from './sealed-component';

// A link written as a generator reads services while it renders, exactly like
// an attribute or a text: the application has to provide them.

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    LinkNeeds: readonly (
      | { path: 'link-needs' }
      | { path: 'link-needs/:productId' }
    )[];
  }
}

const { OpenProduct, provideOpenProduct } = craftService(
  { name: 'OpenProduct', providedIn: 'abstract' },
  abstract<(productId: string) => CraftRouterLinkInput>(),
);
const { Label, provideLabel } = craftService(
  { name: 'Label', providedIn: 'toProvide' },
  function* () {
    yield* state('text', 'Open');
    yield* state('shown', true);
  },
);

const productLink = function* () {
  return (yield* OpenProduct())('p1');
};

const Inline = craftComponent('Inline', () =>
  div([
    a({}, 'Open').pipe(
      CraftRouterLink(function* () {
        return (yield* OpenProduct())('p1');
      }),
    ),
  ]),
);
const Root = craftComponent('Root', () =>
  a({}, 'Open').pipe(CraftRouterLink(productLink)),
);
const Deep = craftComponent('Deep', () =>
  section([craftComponent('Middle', () => div([Inline()]))()]),
);
const Loop = craftComponent('Loop', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, () =>
      li(a({}, 'Open').pipe(CraftRouterLink(productLink))),
    ),
  ),
);
const LoopRow = craftComponent('LoopRow', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li(
        a({}, 'Open').pipe(
          CraftRouterLink(function* () {
            return (yield* OpenProduct())((yield* row()).id);
          }),
        ),
      ),
    ),
  ),
);
const Condition = craftComponent('Condition', () =>
  div([
    ifNode(Label.shown, () => a({}, 'Open').pipe(CraftRouterLink(productLink))),
  ]),
);
const Sealed = sealComponent(
  craftComponent('Sealed', () => section([Inline()])),
);
const PipedAgain = craftComponent('PipedAgain', () =>
  div([a({}, 'Open').pipe(CraftRouterLink(productLink)).pipe(eventAction({}))]),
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

const withTarget = withProviders(() => [
  provideOpenProduct(() => (productId) => ({
    to: 'link-needs/:productId',
    params: { productId },
  })),
]);

type MissingTarget<Path extends string> =
  `Missing provider for the OpenProduct service in path: "${Path}"`;

describe('a link keeps what its generator needs', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('inline', { ...loadCraftComponent(async () => Inline) }),
      craftRoute('root', { ...loadCraftComponent(async () => Root) }),
      craftRoute('deep', { ...loadCraftComponent(async () => Deep) }),
      craftRoute('loop', { ...loadCraftComponent(async () => Loop) }),
      craftRoute('loop-row', { ...loadCraftComponent(async () => LoopRow) }),
      craftRoute('condition', {
        ...loadCraftComponent(async () => Condition),
      }).withProviders(() => [provideLabel()]),
      craftRoute('sealed', { ...loadCraftComponent(async () => Sealed) }),
      craftRoute('again', { ...loadCraftComponent(async () => PipedAgain) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingTarget<
        | 'inline'
        | 'root'
        | 'deep'
        | 'loop'
        | 'loop-row'
        | 'condition'
        | 'sealed'
        | 'again'
      >
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once the route or the component provides it', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('inline', {
        ...loadCraftComponent(async () => Inline.pipe(withTarget)),
      }),
      craftRoute('root', {
        ...loadCraftComponent(async () => Root.pipe(withTarget)),
      }),
      craftRoute('deep', {
        ...loadCraftComponent(async () => Deep),
      }).withProviders(() => [
        provideOpenProduct(() => (productId) => ({
          to: 'link-needs/:productId',
          params: { productId },
        })),
      ]),
      craftRoute('loop', {
        ...loadCraftComponent(async () => Loop.pipe(withTarget)),
      }),
      craftRoute('loop-row', {
        ...loadCraftComponent(async () => LoopRow.pipe(withTarget)),
      }),
      craftRoute('condition', {
        ...loadCraftComponent(async () => Condition.pipe(withTarget)),
      }).withProviders(() => [provideLabel()]),
      craftRoute('sealed', {
        ...loadCraftComponent(async () => Sealed),
      }).withProviders(() => [
        provideOpenProduct(() => (productId) => ({
          to: 'link-needs/:productId',
          params: { productId },
        })),
      ]),
      craftRoute('again', {
        ...loadCraftComponent(async () => PipedAgain.pipe(withTarget)),
      }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('adds up with what the text, the attributes and the siblings need', () => {
    const _Both = craftComponent('Both', () =>
      a({ title: Label.text }, 'Open').pipe(CraftRouterLink(productLink)),
    );
    const _Text = craftComponent('Text', () =>
      div([
        a({}, Label.text).pipe(CraftRouterLink({ to: 'link-needs' })),
        a({}, 'Open').pipe(CraftRouterLink(productLink)),
      ]),
    );
    expectTypeOf<NeedsOf<typeof _Both>>().toEqualTypeOf<
      'OpenProduct' | 'Label'
    >();
    expectTypeOf<NeedsOf<typeof _Text>>().toEqualTypeOf<
      'OpenProduct' | 'Label'
    >();
  });

  it('gives the same contract as an attribute reading the service', () => {
    const _Attribute = craftComponent('Same', () =>
      a(
        {
          href: '#',
          title: function* () {
            return `${(yield* OpenProduct())('p1').to}`;
          },
        },
        'Open',
      ),
    );
    expectTypeOf<ComponentDepsOf<typeof Root>>().toEqualTypeOf<
      ComponentDepsOf<typeof _Attribute>
    >();
  });
});

describe('a link that needs nothing', () => {
  it('leaves the component without needs', () => {
    const local = function* () {
      return { to: 'link-needs' } as const;
    };
    const _Static = craftComponent('Static', () =>
      div([
        a({}, 'Home').pipe(CraftRouterLink({ to: 'link-needs' })),
        a({}, 'None').pipe(CraftRouterLink(null)),
        a({}, 'Read').pipe(CraftRouterLink(() => ({ to: 'link-needs' }))),
        a({}, 'Local').pipe(CraftRouterLink(local)),
      ]),
    );
    expectTypeOf<NeedsOf<typeof _Static>>().toBeNever();
  });

  it('keeps what the element itself needs', () => {
    const _Static = craftComponent('StaticLabel', () =>
      a({}, Label.text).pipe(CraftRouterLink({ to: 'link-needs' })),
    );
    const _Local = craftComponent('LocalLabel', () =>
      a({}, Label.text).pipe(
        CraftRouterLink(function* () {
          return { to: 'link-needs' };
        }),
      ),
    );
    expectTypeOf<NeedsOf<typeof _Static>>().toEqualTypeOf<'Label'>();
    expectTypeOf<NeedsOf<typeof _Local>>().toEqualTypeOf<'Label'>();
  });

  it('still refuses a wrong target, written out or returned', () => {
    // @ts-expect-error this route takes a productId
    CraftRouterLink({ to: 'link-needs/:productId' });
    // @ts-expect-error `extra` is not a link option
    CraftRouterLink({ to: 'link-needs', extra: true });
    // @ts-expect-error unknown route
    CraftRouterLink({ to: 'link-needs-unknown' });
    CraftRouterLink(
      // @ts-expect-error this route takes a productId
      function* () {
        yield* OpenProduct();
        return { to: 'link-needs/:productId' };
      },
    );
  });
});
