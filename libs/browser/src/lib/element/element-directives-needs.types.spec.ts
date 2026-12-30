import {
  abstract,
  craftComputed,
  craftException,
  craftGen,
  state,
  craftAppConfig,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  withProviders,
  type ComponentDepsOf,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { copyText } from '../../index';
import {
  bootstrapCraft,
  button,
  craftComponent,
  CraftRouterOutlet,
  div,
  forNode,
  li,
  loadCraftComponent,
  provideCraftRootComponent,
  ul,
} from '@craft-ts/component';
import { describe, expectTypeOf, it } from 'vitest';
import {
  dismissable,
  elementSize,
  elementVisibility,
  reachEnd,
  type CraftDismissal,
  type CraftElementSize,
  type CraftElementVisibility,
} from '../../element';

// These callbacks read services when the browser reports something, and the
// conditions while the element is mounted: the application has to provide them,
// as for the handler of an ordinary `click`.

const { OpenProduct, provideOpenProduct } = craftService(
  { name: 'OpenProduct', providedIn: 'abstract' },
  abstract<(productId: string) => string>(),
);
const { Label } = craftService(
  { name: 'Label', providedIn: 'toProvide' },
  function* () {
    yield* state('text', 'Open');
  },
);

const open = function* () {
  (yield* OpenProduct())('p1');
};
const { Gate, provideGate } = craftService(
  { name: 'Gate', providedIn: 'toProvide' },
  function* () {
    yield* state('open', true);
  },
);

const items = [{ id: 'p1' }];
const track = (item: { readonly id: string }) => item.id;

const Size = craftComponent('Size', () =>
  div([
    div({}).pipe(
      elementSize({
        onElementSize: function* (size) {
          (yield* OpenProduct())(String(size.width));
        },
      }),
    ),
  ]),
);
const Visibility = craftComponent('Visibility', () =>
  div({}).pipe(elementVisibility({ onElementVisibility: open })),
);
const Reach = craftComponent('Reach', () =>
  div({}).pipe(reachEnd({ reachEndEnabled: () => true, onReachEnd: open })),
);
const Dismiss = craftComponent('Dismiss', () =>
  div({}).pipe(dismissable({ onDismiss: open })),
);
const SizeRow = craftComponent('SizeRow', () =>
  ul(
    forNode(items, { track }, (row) =>
      li('x').pipe(
        elementSize({
          onElementSize: function* () {
            (yield* OpenProduct())((yield* row()).id);
          },
        }),
      ),
    ),
  ),
);
const VisibilityRow = craftComponent('VisibilityRow', () =>
  ul(
    forNode(items, { track }, (row) =>
      li('x').pipe(
        elementVisibility({
          onElementVisibility: function* () {
            (yield* OpenProduct())((yield* row()).id);
          },
        }),
      ),
    ),
  ),
);
const ReachRow = craftComponent('ReachRow', () =>
  ul(
    forNode(items, { track }, (row) =>
      li('x').pipe(
        reachEnd({
          onReachEnd: function* () {
            (yield* OpenProduct())((yield* row()).id);
          },
        }),
      ),
    ),
  ),
);
const DismissRow = craftComponent('DismissRow', () =>
  ul(
    forNode(items, { track }, (row) =>
      li('x').pipe(
        dismissable({
          onDismiss: function* () {
            (yield* OpenProduct())((yield* row()).id);
          },
        }),
      ),
    ),
  ),
);
const PipedAgain = craftComponent('PipedAgain', () =>
  div({})
    .pipe(elementSize({ onElementSize: open }))
    .pipe(dismissable({ onDismiss: () => undefined })),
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

describe('an element directive keeps what its callbacks need', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('size', { ...loadCraftComponent(async () => Size) }),
      craftRoute('visibility', {
        ...loadCraftComponent(async () => Visibility),
      }),
      craftRoute('reach', { ...loadCraftComponent(async () => Reach) }),
      craftRoute('dismiss', { ...loadCraftComponent(async () => Dismiss) }),
      craftRoute('size-row', { ...loadCraftComponent(async () => SizeRow) }),
      craftRoute('visibility-row', {
        ...loadCraftComponent(async () => VisibilityRow),
      }),
      craftRoute('reach-row', { ...loadCraftComponent(async () => ReachRow) }),
      craftRoute('dismiss-row', {
        ...loadCraftComponent(async () => DismissRow),
      }),
      craftRoute('again', { ...loadCraftComponent(async () => PipedAgain) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<
        | 'size'
        | 'visibility'
        | 'reach'
        | 'dismiss'
        | 'size-row'
        | 'visibility-row'
        | 'reach-row'
        | 'dismiss-row'
        | 'again'
      >
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('size', {
        ...loadCraftComponent(async () => Size),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('visibility', {
        ...loadCraftComponent(async () => Visibility),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('reach', {
        ...loadCraftComponent(async () => Reach),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('dismiss', {
        ...loadCraftComponent(async () => Dismiss),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('size-row', {
        ...loadCraftComponent(async () => SizeRow),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('visibility-row', {
        ...loadCraftComponent(async () => VisibilityRow),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('reach-row', {
        ...loadCraftComponent(async () => ReachRow),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('dismiss-row', {
        ...loadCraftComponent(async () => DismissRow),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('again', {
        ...loadCraftComponent(async () => PipedAgain),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('names the service a condition reads', () => {
    const Reached = craftComponent('Reached', () =>
      div({}).pipe(
        reachEnd({ reachEndEnabled: Gate.open, onReachEnd: () => undefined }),
      ),
    );
    const Dismissed = craftComponent('Dismissed', () =>
      div({}).pipe(
        dismissable({
          dismissEnabled: function* () {
            return yield* Gate.open();
          },
          onDismiss: () => undefined,
        }),
      ),
    );
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('reached', { ...loadCraftComponent(async () => Reached) }),
      craftRoute('dismissed', { ...loadCraftComponent(async () => Dismissed) }),
      craftRoute('provided', {
        ...loadCraftComponent(async () => Reached),
      }).withProviders(() => [provideGate()]),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<`Missing provider for the Gate service in path: "${
      | 'reached'
      | 'dismissed'}". Fix: withProviders(() => [provideGate()])`>();
  });

  it('gives the same contract as a click', () => {
    const _Click = craftComponent('Same', () => button({ click: open }));
    const _Size = craftComponent('Same', () =>
      button({}).pipe(elementSize({ onElementSize: open })),
    );
    expectTypeOf<NeedsOf<typeof _Click>>().toEqualTypeOf<'OpenProduct'>();
    expectTypeOf<ComponentDepsOf<typeof _Size>>().toEqualTypeOf<
      ComponentDepsOf<typeof _Click>
    >();
  });

  it('adds up over the callbacks, the pipes and the attributes', () => {
    const _All = craftComponent('All', () =>
      div({ title: Label.text })
        .pipe(dismissable({ dismissEnabled: Gate.open, onDismiss: open }))
        .pipe(elementSize({ onElementSize: () => undefined })),
    );
    expectTypeOf<NeedsOf<typeof _All>>().toEqualTypeOf<
      'OpenProduct' | 'Gate' | 'Label'
    >();
  });
});

describe('an element directive that needs nothing', () => {
  it('leaves the component without needs', () => {
    const _Plain = craftComponent('Plain', function* () {
      const on = yield* craftComputed('on', () => true);
      return div({})
        .pipe(elementSize({ onElementSize: ({ width }) => width }))
        .pipe(elementVisibility({ onElementVisibility: () => undefined }))
        .pipe(reachEnd({ reachEndEnabled: on, onReachEnd: () => undefined }))
        .pipe(dismissable({ dismissEnabled: on, onDismiss: () => undefined }));
    });
    expectTypeOf<NeedsOf<typeof _Plain>>().toBeNever();
  });

  it('types what each callback receives', () => {
    elementSize({
      onElementSize: function* (size, element) {
        expectTypeOf(size).toEqualTypeOf<CraftElementSize>();
        expectTypeOf(element).toEqualTypeOf<Element>();
        yield* OpenProduct();
      },
    });
    elementVisibility({
      onElementVisibility: (visibility, element) => {
        expectTypeOf(visibility).toEqualTypeOf<CraftElementVisibility>();
        expectTypeOf(element).toEqualTypeOf<Element>();
      },
    });
    reachEnd({
      onReachEnd: (element) => {
        expectTypeOf(element).toEqualTypeOf<Element>();
      },
    });
    dismissable({
      onDismiss: (dismissal, element) => {
        expectTypeOf(dismissal).toEqualTypeOf<CraftDismissal>();
        expectTypeOf(element).toEqualTypeOf<Element>();
      },
    });
  });

  it('still refuses a wrong option or condition', () => {
    // @ts-expect-error unknown option
    elementSize({ onElementSize: () => 1, once: true });
    // @ts-expect-error the callback is required
    elementVisibility({ rootMargin: '0px' });
    // @ts-expect-error a condition answers a boolean
    reachEnd({ reachEndEnabled: () => 'yes', onReachEnd: () => 1 });
    dismissable({
      // @ts-expect-error a condition answers a boolean, in a generator too
      dismissEnabled: function* () {
        return 'yes';
      },
      onDismiss: () => 1,
    });
  });
});

describe('an element directive keeps what its callbacks may raise', () => {
  const refuse = craftGen(function* () {
    return craftException({ _tag: 'REFUSED' });
  });

  it('refuses a forgotten exception from every callback, as a click does', () => {
    // @ts-expect-error 'REFUSED' has no catchNode
    craftComponent('Click', () => button({ click: () => refuse() }));
    // @ts-expect-error 'REFUSED' has no catchNode
    craftComponent('Size', () =>
      div('x').pipe(elementSize({ onElementSize: () => refuse() })),
    );
    // @ts-expect-error 'REFUSED' has no catchNode
    craftComponent('Visibility', () =>
      div('x').pipe(elementVisibility({ onElementVisibility: () => refuse() })),
    );
    // @ts-expect-error 'REFUSED' has no catchNode
    craftComponent('Reach', () =>
      div('x').pipe(reachEnd({ onReachEnd: () => refuse() })),
    );
    // @ts-expect-error 'REFUSED' has no catchNode
    craftComponent('Dismiss', () =>
      div('x').pipe(dismissable({ onDismiss: () => refuse() })),
    );
    // @ts-expect-error the clipboard exceptions have no catchNode
    craftComponent('Copy', () =>
      div('x').pipe(dismissable({ onDismiss: () => copyText('a') })),
    );
  });
});
