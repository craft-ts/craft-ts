import {
  abstract,
  craftMethod,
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
import { describe, expectTypeOf, it } from 'vitest';
import { bootstrapCraft } from './bootstrap';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { eventAction, type EventActions } from './event-action';
import { forNode } from './for-node';
import { button, div, li, ul } from './hyperscript';

// An action reads services when its event fires, exactly like the handler of an
// ordinary `click`: the application has to provide them.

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
const { Panel } = craftService(
  { name: 'Panel', providedIn: 'toProvide' },
  function* () {
    yield* state('open', false, function* ({ update }) {
      yield* craftMethod('toggle', () => update((value) => !value));
    });
  },
);

const Inline = craftComponent('Inline', () =>
  div([
    button({}, 'Open').pipe(
      eventAction({
        click: {
          action: function* () {
            (yield* OpenProduct())('p1');
          },
          stopPropagation: true,
        },
      }),
    ),
  ]),
);
const Second = craftComponent('Second', () =>
  button({}, 'Open').pipe(
    eventAction({
      click: { action: () => undefined },
      keydown: { action: open },
    }),
  ),
);
const LoopRow = craftComponent('LoopRow', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li(
        button({}, 'Open').pipe(
          eventAction({
            click: {
              action: function* () {
                (yield* OpenProduct())((yield* row()).id);
              },
            },
          }),
        ),
      ),
    ),
  ),
);
const PipedAgain = craftComponent('PipedAgain', () =>
  button({}, 'Open')
    .pipe(eventAction({ click: { action: open } }))
    .pipe(eventAction({ keydown: { action: () => undefined } })),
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

describe('an event action keeps what it needs', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('inline', { ...loadCraftComponent(async () => Inline) }),
      craftRoute('second', { ...loadCraftComponent(async () => Second) }),
      craftRoute('loop-row', { ...loadCraftComponent(async () => LoopRow) }),
      craftRoute('again', { ...loadCraftComponent(async () => PipedAgain) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<'inline' | 'second' | 'loop-row' | 'again'>
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('inline', {
        ...loadCraftComponent(async () => Inline),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('second', {
        ...loadCraftComponent(async () => Second),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('loop-row', {
        ...loadCraftComponent(async () => LoopRow),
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

  it('adds up over the events, the pipes and the attributes', () => {
    const _Events = craftComponent('Events', () =>
      button({}, 'Open').pipe(
        eventAction({
          click: { action: open },
          keydown: { action: Panel.open.toggle },
        }),
      ),
    );
    const _Pipes = craftComponent('Pipes', () =>
      button({ title: Label.text }, 'Open')
        .pipe(eventAction({ click: { action: open } }))
        .pipe(eventAction({ keydown: { action: Panel.open.toggle } })),
    );
    expectTypeOf<NeedsOf<typeof _Events>>().toEqualTypeOf<
      'OpenProduct' | 'Panel'
    >();
    expectTypeOf<NeedsOf<typeof _Pipes>>().toEqualTypeOf<
      'OpenProduct' | 'Panel' | 'Label'
    >();
  });
});

describe('an event action answers like an ordinary click', () => {
  const sometimes = (event: MouseEvent) =>
    event.altKey ? Panel.open.toggle() : undefined;

  it('gives the same contract, whatever the way the action is written', () => {
    const _Generator = craftComponent('Same', () => button({ click: open }));
    const _Generator2 = craftComponent('Same', () =>
      button({}).pipe(eventAction({ click: { action: open } })),
    );
    const _Method = craftComponent('Same', () =>
      button({ click: Panel.open.toggle }),
    );
    const _Method2 = craftComponent('Same', () =>
      button({}).pipe(eventAction({ click: { action: Panel.open.toggle } })),
    );
    const _Called = craftComponent('Same', () =>
      button({ click: () => Panel.open.toggle() }),
    );
    const _Called2 = craftComponent('Same', () =>
      button({}).pipe(
        eventAction({ click: { action: () => Panel.open.toggle() } }),
      ),
    );
    const _Sometimes = craftComponent('Same', () =>
      button({ click: sometimes }),
    );
    const _Sometimes2 = craftComponent('Same', () =>
      button({}).pipe(eventAction({ click: { action: sometimes } })),
    );
    expectTypeOf<NeedsOf<typeof _Generator>>().toEqualTypeOf<'OpenProduct'>();
    expectTypeOf<NeedsOf<typeof _Method>>().toEqualTypeOf<'Panel'>();
    expectTypeOf<NeedsOf<typeof _Called>>().toEqualTypeOf<'Panel'>();
    expectTypeOf<ComponentDepsOf<typeof _Generator2>>().toEqualTypeOf<
      ComponentDepsOf<typeof _Generator>
    >();
    expectTypeOf<ComponentDepsOf<typeof _Method2>>().toEqualTypeOf<
      ComponentDepsOf<typeof _Method>
    >();
    expectTypeOf<ComponentDepsOf<typeof _Called2>>().toEqualTypeOf<
      ComponentDepsOf<typeof _Called>
    >();
    expectTypeOf<ComponentDepsOf<typeof _Sometimes2>>().toEqualTypeOf<
      ComponentDepsOf<typeof _Sometimes>
    >();
  });
});

describe('an event action that needs nothing', () => {
  it('leaves the component without needs, and the element with its own', () => {
    const _Plain = craftComponent('Plain', () =>
      button({}, 'Open').pipe(
        eventAction({ click: { action: () => undefined } }),
      ),
    );
    const _Labelled = craftComponent('Labelled', () =>
      button({}, Label.text).pipe(
        eventAction({
          click: { action: () => undefined },
          keydown: {
            action: function* () {
              return 1;
            },
          },
        }),
      ),
    );
    expectTypeOf<NeedsOf<typeof _Plain>>().toBeNever();
    expectTypeOf<NeedsOf<typeof _Labelled>>().toEqualTypeOf<'Label'>();
  });

  it('types the event from its name', () => {
    eventAction({
      click: {
        action: (event) => {
          expectTypeOf(event).toEqualTypeOf<
            GlobalEventHandlersEventMap['click']
          >();
        },
      },
      keydown: {
        action: function* (event) {
          expectTypeOf(event).toEqualTypeOf<KeyboardEvent>();
          yield* OpenProduct();
        },
      },
    });
  });

  it('accepts actions declared apart', () => {
    const actions: EventActions = { click: { action: () => 1 } };
    eventAction(actions);
    eventAction({ click: undefined });
  });

  it('still refuses a wrong name, option or action', () => {
    // @ts-expect-error unknown event
    eventAction({ clik: { action: () => 1 } });
    // @ts-expect-error unknown event beside a known one
    eventAction({ click: { action: () => 1 }, clik: { action: () => 1 } });
    // @ts-expect-error unknown option
    eventAction({ click: { action: () => 1, once: true } });
    // @ts-expect-error the action is required
    eventAction({ click: { preventDefault: true } });
    // @ts-expect-error a click is not a keyboard event
    eventAction({ click: { action: (event: KeyboardEvent) => event.key } });
  });
});
