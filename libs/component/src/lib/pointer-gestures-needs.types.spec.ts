import {
  abstract,
  drag,
  state,
  swipe,
  type CraftDragProps,
  type CraftPointerGesture,
  type CraftSwipeGesture,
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
import { describe, expectTypeOf, it } from 'vitest';
import { bootstrapCraft } from './bootstrap';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { forNode } from './for-node';
import { button, div, li, ul } from './hyperscript';

// A gesture callback reads services when the gesture happens, exactly like the
// handler of an ordinary `click`: the application has to provide them.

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

const DragStart = craftComponent('DragStart', () =>
  div([button({}).pipe(drag({ onDragStart: open }))]),
);
const DragPreview = craftComponent('DragPreview', () =>
  button({}).pipe(drag({ onDragPreview: open, onDrop: () => undefined })),
);
const Drop = craftComponent('Drop', () =>
  button({}).pipe(
    drag({
      dragThreshold: 8,
      onDrop: function* (gesture) {
        (yield* OpenProduct())(gesture.pointerType);
      },
    }),
  ),
);
const DragCancel = craftComponent('DragCancel', () =>
  button({}).pipe(drag({ onDragCancel: open })),
);
const Swipe = craftComponent('Swipe', () =>
  button({}).pipe(
    swipe({
      onSwipe: function* (gesture) {
        (yield* OpenProduct())(gesture.direction);
      },
    }),
  ),
);
const DragRow = craftComponent('DragRow', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li('x').pipe(
        drag({
          onDrop: function* () {
            (yield* OpenProduct())((yield* row()).id);
          },
        }),
      ),
    ),
  ),
);
const SwipeRow = craftComponent('SwipeRow', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li('x').pipe(
        swipe({
          onSwipe: function* () {
            (yield* OpenProduct())((yield* row()).id);
          },
        }),
      ),
    ),
  ),
);
const PipedAgain = craftComponent('PipedAgain', () =>
  button({})
    .pipe(swipe({ onSwipe: open }))
    .pipe(drag()),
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

describe('a pointer gesture keeps what its callbacks need', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('drag-start', {
        ...loadCraftComponent(async () => DragStart),
      }),
      craftRoute('drag-preview', {
        ...loadCraftComponent(async () => DragPreview),
      }),
      craftRoute('drop', { ...loadCraftComponent(async () => Drop) }),
      craftRoute('drag-cancel', {
        ...loadCraftComponent(async () => DragCancel),
      }),
      craftRoute('swipe', { ...loadCraftComponent(async () => Swipe) }),
      craftRoute('drag-row', { ...loadCraftComponent(async () => DragRow) }),
      craftRoute('swipe-row', { ...loadCraftComponent(async () => SwipeRow) }),
      craftRoute('again', { ...loadCraftComponent(async () => PipedAgain) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<
        | 'drag-start'
        | 'drag-preview'
        | 'drop'
        | 'drag-cancel'
        | 'swipe'
        | 'drag-row'
        | 'swipe-row'
        | 'again'
      >
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('drag-start', {
        ...loadCraftComponent(async () => DragStart),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('drag-preview', {
        ...loadCraftComponent(async () => DragPreview),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('drop', {
        ...loadCraftComponent(async () => Drop),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('drag-cancel', {
        ...loadCraftComponent(async () => DragCancel),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('swipe', {
        ...loadCraftComponent(async () => Swipe),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('drag-row', {
        ...loadCraftComponent(async () => DragRow),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('swipe-row', {
        ...loadCraftComponent(async () => SwipeRow),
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

  it('gives the same contract as a click, plus what the element needs', () => {
    const _Click = craftComponent('Same', () => button({ click: open }));
    const _Drag = craftComponent('Same', () =>
      button({}).pipe(drag({ onDrop: open })),
    );
    const _Swipe = craftComponent('Same', () =>
      button({}).pipe(swipe({ onSwipe: open })),
    );
    const _Both = craftComponent('Both', () =>
      button({ title: Label.text })
        .pipe(drag({ onDrop: open }))
        .pipe(swipe({ onSwipe: () => undefined })),
    );
    expectTypeOf<NeedsOf<typeof _Click>>().toEqualTypeOf<'OpenProduct'>();
    expectTypeOf<ComponentDepsOf<typeof _Drag>>().toEqualTypeOf<
      ComponentDepsOf<typeof _Click>
    >();
    expectTypeOf<ComponentDepsOf<typeof _Swipe>>().toEqualTypeOf<
      ComponentDepsOf<typeof _Click>
    >();
    expectTypeOf<NeedsOf<typeof _Both>>().toEqualTypeOf<
      'OpenProduct' | 'Label'
    >();
  });
});

describe('a pointer gesture that needs nothing', () => {
  it('leaves the component without needs', () => {
    const _Plain = craftComponent('Plain', () =>
      button({})
        .pipe(drag())
        .pipe(drag({ onDrop: () => undefined }))
        .pipe(swipe())
        .pipe(swipe({ onSwipe: (gesture) => gesture.direction })),
    );
    expectTypeOf<NeedsOf<typeof _Plain>>().toBeNever();
  });

  it('types the gesture and the element', () => {
    drag({
      onDragStart: (gesture, element) => {
        expectTypeOf(gesture).toEqualTypeOf<CraftPointerGesture>();
        expectTypeOf(element).toEqualTypeOf<Element>();
      },
      onDrop: function* (gesture, element) {
        expectTypeOf(gesture).toEqualTypeOf<CraftPointerGesture>();
        expectTypeOf(element).toEqualTypeOf<Element>();
        yield* OpenProduct();
      },
    });
    swipe({
      onSwipe: (gesture, element) => {
        expectTypeOf(gesture).toEqualTypeOf<CraftSwipeGesture>();
        expectTypeOf(element).toEqualTypeOf<Element>();
      },
    });
    const props: CraftDragProps = { onDrop: () => 1 };
    drag(props);
  });

  it('still refuses a wrong option', () => {
    // @ts-expect-error unknown option
    drag({ onDropp: () => 1 });
    // @ts-expect-error unknown option beside a known one
    drag({ onDrop: () => 1, threshold: 1 });
    // @ts-expect-error unknown option
    swipe({ onSwipped: () => 1 });
  });
});
