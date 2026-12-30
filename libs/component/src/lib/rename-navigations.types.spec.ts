import {
  craftAppConfig,
  craftException,
  craftGen,
  craftRoute,
  craftRoutes,
  craftService,
  navigate,
  parentRoute,
  provideCraftRouter,
  state,
  withProviders,
  type ComponentDepsOf,
  type CraftAppMissing,
  type CraftNavigationsOf,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { catchNode } from './catch-node';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { deferNode } from './defer-node';
import { forNode } from './for-node';
import { handleNavigations } from './handle-navigations';
import { a, button, div, li } from './hyperscript';
import { ifNode } from './if-node';
import { pendingNode } from './pending-node';
import { renameNavigations } from './rename-navigations';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    RenamedNavigations: readonly (
      | { path: 'renamed-home' }
      | { path: 'renamed-product/:productId' }
    )[];
  }
}

const { RenamedProduct } = craftService(
  { name: 'RenamedProduct', providedIn: 'toProvide' },
  function* () {
    yield* state('id', 'p1');
  },
);

const broken = craftGen(function* () {
  return craftException({ _tag: 'BROKEN' });
});

const Panel = craftComponent('Panel', () =>
  div([
    a('back', { data: () => ({ from: 'panel' }) }, 'Retour'),
    a(
      'open',
      {
        data: function* () {
          return { productId: yield* RenamedProduct.id() };
        },
      },
      'Voir',
    ),
  ]),
);

type NamesOf<Component> = keyof CraftNavigationsOf<Component>;
type DataOf<
  Component,
  Name extends NamesOf<Component>,
> = CraftNavigationsOf<Component>[Name] extends (data: infer Data) => unknown
  ? Data
  : never;

describe('renameNavigations', () => {
  it('gives another name to what rises, with the same data', () => {
    const _Page = craftComponent('RenamedPage', () =>
      div([
        Panel().pipe(renameNavigations({ back: 'closePanel' })),
        a('back', {}, 'Retour'),
      ]),
    );
    expectTypeOf<NamesOf<typeof _Page>>().toEqualTypeOf<
      'back' | 'closePanel' | 'open'
    >();
    expectTypeOf<DataOf<typeof _Page, 'closePanel'>>().toEqualTypeOf<{
      from: string;
    }>();
    expectTypeOf<DataOf<typeof _Page, 'back'>>().toEqualTypeOf<{}>();
    // The other needs of the component are still there.
    expectTypeOf<
      keyof ComponentDepsOf<typeof _Page>['missingProvider']
    >().toEqualTypeOf<
      | 'RenamedProduct'
      | 'navigation:back'
      | 'navigation:closePanel'
      | 'navigation:open'
    >();
  });

  it('works on an element, a list, a condition, a lazy component and a button', () => {
    const _Page = craftComponent('RenamedNodes', function* () {
      const open = yield* state('open', true);
      return div([
        div([a('one', {}, '1')]).pipe(renameNavigations({ one: 'first' })),
        forNode([{ id: 1 }], { track: (row) => row.id }, () =>
          li(a('two', {}, '2')),
        ).pipe(renameNavigations({ two: 'second' })),
        ifNode(open, () => a('three', {}, '3')).pipe(
          renameNavigations({ three: 'third' }),
        ),
        deferNode(async () => ({ Panel }))
          .pick('Panel')
          .pipe(renameNavigations({ open: 'fourth', back: 'fifth' })),
        button(
          {
            type: 'button',
            *click() {
              yield* navigate('six', { id: 6 });
            },
          },
          '6',
        ).pipe(renameNavigations({ six: 'sixth' })),
      ]);
    });
    expectTypeOf<NamesOf<typeof _Page>>().toEqualTypeOf<
      'first' | 'second' | 'third' | 'fourth' | 'fifth' | 'sixth'
    >();
    expectTypeOf<DataOf<typeof _Page, 'fourth'>>().toEqualTypeOf<{
      productId: string;
    }>();
    expectTypeOf<DataOf<typeof _Page, 'sixth'>>().toEqualTypeOf<{
      id: number;
    }>();
  });

  it('works above a waiting screen and an error screen', () => {
    const Broken = craftComponent('RenamedBroken', function* () {
      yield* broken();
      return a('back', {}, 'Retour');
    });
    const _Page = craftComponent('RenamedScreens', () =>
      div([
        Broken()
          .pipe(
            catchNode.exhaustive({ BROKEN: () => a('retry', {}, 'Encore') }),
          )
          .pipe(renameNavigations({ retry: 'retryPanel', back: 'closePanel' })),
        div([a('stop', {}, 'Stop')])
          .pipe(pendingNode())
          .pipe(renameNavigations({ stop: 'stopPanel' })),
      ]),
    );
    expectTypeOf<NamesOf<typeof _Page>>().toEqualTypeOf<
      'retryPanel' | 'closePanel' | 'stopPanel'
    >();
  });

  it('keeps what the node still has to handle', () => {
    const Broken = craftComponent('RenamedUnhandled', function* () {
      yield* broken();
      return a('back', {}, 'Retour');
    });
    const renamed = Broken().pipe(renameNavigations({ back: 'closePanel' }));
    // @ts-expect-error BROKEN is still to be caught
    div([renamed]);
    div([renamed.pipe(catchNode.exhaustive({ BROKEN: () => div('!') }))]);
  });

  it('refuses a name the node does not ask for', () => {
    // @ts-expect-error no link has this name
    Panel().pipe(renameNavigations({ close: 'closePanel' }));
    const names = renameNavigations({ close: 'closePanel' });
    // @ts-expect-error no link has this name
    Panel().pipe(names);
    Panel()
      .pipe(renameNavigations({ back: 'closePanel' }))
      // @ts-expect-error `back` no longer exists above the first pipe
      .pipe(renameNavigations({ back: 'closeAgain' }));
  });

  it('refuses a new name the route could not read', () => {
    const text = 'closePanel' as string;
    const pattern: `close${string}` = 'closePanel';
    // @ts-expect-error write the new name in full letters
    Panel().pipe(renameNavigations({ back: text }));
    // @ts-expect-error write the new name in full letters
    Panel().pipe(renameNavigations({ back: pattern }));
    const maybe: { back?: 'closePanel' } = {};
    // @ts-expect-error renamed or not: the route could not tell
    Panel().pipe(renameNavigations(maybe));
  });

  it('asks an answer for each name of a union', () => {
    const either = 'closePanel' as 'closePanel' | 'closeDrawer';
    const Page = craftComponent('RenamedEither', () =>
      div([Panel().pipe(renameNavigations({ back: either }))]),
    );
    expectTypeOf<NamesOf<typeof Page>>().toEqualTypeOf<
      'closePanel' | 'closeDrawer' | 'open'
    >();
    expectTypeOf<DataOf<typeof Page, 'closeDrawer'>>().toEqualTypeOf<{
      from: string;
    }>();
  });

  it('twice, exchanged, or towards a name that is already there', () => {
    const _Twice = craftComponent('RenamedTwice', () =>
      div([
        Panel()
          .pipe(renameNavigations({ back: 'close' }))
          .pipe(renameNavigations({ close: 'closePanel' })),
      ]),
    );
    expectTypeOf<NamesOf<typeof _Twice>>().toEqualTypeOf<
      'closePanel' | 'open'
    >();

    const _Exchanged = craftComponent('RenamedExchanged', () =>
      div([Panel().pipe(renameNavigations({ back: 'open', open: 'back' }))]),
    );
    expectTypeOf<DataOf<typeof _Exchanged, 'open'>>().toEqualTypeOf<{
      from: string;
    }>();
    expectTypeOf<DataOf<typeof _Exchanged, 'back'>>().toEqualTypeOf<{
      productId: string;
    }>();

    // Like two links of the same name: the answer receives either data.
    const Joined = craftComponent('RenamedJoined', () =>
      div([Panel().pipe(renameNavigations({ back: 'open' }))]),
    );
    craftRoute('a', {
      ...loadCraftComponent(async () => Joined),
      handleNavigations: {
        open: (data) => {
          expectTypeOf(data).toEqualTypeOf<
            { from: string } | { productId: string }
          >();
          return { to: 'renamed-home' };
        },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Joined),
      handleNavigations: {
        // @ts-expect-error one of the two links has no productId
        open: ({ productId }) => ({
          to: 'renamed-product/:productId',
          params: { productId },
        }),
      },
    });
  });

  it('below and above an answer of the component', () => {
    const _Below = craftComponent('RenamedBelow', () =>
      handleNavigations(
        Panel().pipe(renameNavigations({ back: 'closePanel' })),
        { closePanel: () => ({ to: 'renamed-home' }) },
      ),
    );
    expectTypeOf<NamesOf<typeof _Below>>().toEqualTypeOf<'open'>();

    const _Above = craftComponent('RenamedAbove', () =>
      handleNavigations(Panel(), {
        back: () => ({ to: 'renamed-home' }),
      }).pipe(renameNavigations({ open: 'openPanel' })),
    );
    expectTypeOf<NamesOf<typeof _Above>>().toEqualTypeOf<'openPanel'>();

    handleNavigations(Panel().pipe(renameNavigations({ back: 'closePanel' })), {
      // @ts-expect-error this name stopped at the pipe
      back: () => ({ to: 'renamed-home' }),
    });
  });

  it('up to the route, and to the route above it', () => {
    const App = craftComponent('RenamedApp', () => div([CraftRouterOutlet()]));
    const Page = craftComponent('RenamedChild', () =>
      div([a('back', {}, 'Retour')]).pipe(
        renameNavigations({ back: 'closePanel' }),
      ),
    );
    const { renamedChildRoutes } = craftRoutes('renamedChild', [
      craftRoute('one', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: { closePanel: parentRoute },
      }),
    ]);
    const { renamedParentRoutes } = craftRoutes('renamedParent', [
      craftRoute('parent', {
        ...loadCraftComponent(async () => App),
        children: renamedChildRoutes.toRoutes(),
        handleNavigations: { closePanel: () => ({ to: 'renamed-home' }) },
      }),
    ]);
    const config = craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(App),
        provideCraftRouter(renamedParentRoutes.toRoutes()),
      ]),
    );
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    craftRoute('two', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error `back` was renamed
      handleNavigations: { back: () => ({ to: 'renamed-home' }) },
    });
  });
});
