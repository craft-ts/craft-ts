import {
  craftAppConfig,
  craftRoute,
  craftRoutes,
  craftService,
  craftSleep,
  parentRoute,
  provideCraftRouter,
  state,
  withProviders,
  type CraftAppMissing,
  type CraftCompiledRoute,
  type CraftNavigationHandler,
  type CraftNavigationsOf,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { handleNavigations } from './handle-navigations';
import { a, div } from './hyperscript';
import { renameNavigations } from './rename-navigations';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NavigationTables: readonly { path: 'table-home' }[];
  }
}

const { Proof } = craftService(
  { name: 'Proof', providedIn: 'toProvide' },
  function* () {
    yield* state('entry', 1);
  },
);

const Leaf = craftComponent('TableLeaf', () =>
  div([a('go', { data: { seq: 42 } }, 'Go'), a('more', {}, 'More')]),
);
const page = loadCraftComponent(async () => Leaf);
const Root = craftComponent('TableRoot', () => CraftRouterOutlet());

function app<const Routes extends readonly CraftCompiledRoute[]>(
  routes: Routes,
) {
  return craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(Root),
      provideCraftRouter(routes),
    ]),
  );
}

type Home = { readonly to: 'table-home' };
const home = (): Home => ({ to: 'table-home' });
function* waitAndGo() {
  yield* craftSleep(1);
  return home();
}
function* readAndGo() {
  yield* Proof.entry();
  return home();
}
// A boolean for the types, whatever its value: these tests also run.
const flag = Boolean(1);
const either = <One, Other>(one: One, other: Other): One | Other =>
  flag ? one : other;

describe('a dictionary: the names are not written', () => {
  const bySku: Record<string, (data: { sku: number }) => Home> = {};
  const byPattern: { readonly [Name in `go${string}`]: typeof home } = {};
  const byNumber: Record<number, typeof home> = {};
  const anyAnswer: Record<string, CraftNavigationHandler<never>> = {};
  const both: {
    readonly [name: string]: typeof home;
    readonly go: typeof home;
    readonly more: typeof home;
  } = { go: home, more: home };

  it('is refused in a component, even above a route that answers', () => {
    // @ts-expect-error the names are not written
    handleNavigations(Leaf(), bySku);
    // @ts-expect-error nor are those of a pattern
    handleNavigations(Leaf(), byPattern);
    // @ts-expect-error nor are numbers
    handleNavigations(Leaf(), byNumber);
    // @ts-expect-error nor when any answer is taken
    handleNavigations(Leaf(), anyAnswer);
    // @ts-expect-error nor beside written names: the others could answer too
    handleNavigations(Leaf(), both);
  });
  it('is refused on a route', () => {
    // @ts-expect-error the names are not written
    craftRoute('t', { ...page, handleNavigations: bySku });
    // @ts-expect-error nor are those of a pattern
    craftRoute('t', { ...page, handleNavigations: byPattern });
    // @ts-expect-error nor when any answer is taken
    craftRoute('t', { ...page, handleNavigations: anyAnswer });
    // @ts-expect-error nor beside written names
    craftRoute('t', { ...page, handleNavigations: both });
    // @ts-expect-error nor on a route with exception handlers
    craftRoute('t', { ...page, handleNavigations: both }, {});
  });
  it('is refused for new names', () => {
    const names: Record<string, 'exit'> = {};
    const pattern: { readonly [Name in `go${string}`]: 'exit' } = {};
    const beside: { readonly [name: string]: 'exit'; readonly go: 'exit' } = {
      go: 'exit',
    };
    // @ts-expect-error the names are not written
    Leaf().pipe(renameNavigations(names));
    // @ts-expect-error nor are those of a pattern
    Leaf().pipe(renameNavigations(pattern));
    // @ts-expect-error nor beside a written one
    Leaf().pipe(renameNavigations(beside));
    // @ts-expect-error nor before the pipe
    renameNavigations(names);
  });
});

describe('a choice between tables', () => {
  const byService = { go: readAndGo };
  const slow = { go: waitAndGo };
  const other = { more: home };
  const empty = {};

  it('is refused in a component', () => {
    // @ts-expect-error the names differ: nothing of "go" would be checked
    handleNavigations(Leaf(), either(byService, other));
    // @ts-expect-error nor beside an empty one
    handleNavigations(Leaf(), either(slow, empty));
    // @ts-expect-error nor written in place
    handleNavigations(Leaf(), flag ? { go: waitAndGo } : {});
    // @ts-expect-error nor written in place with other names
    handleNavigations(Leaf(), flag ? { go: readAndGo } : { more: home });
    // @ts-expect-error nor when both have the same names
    handleNavigations(Leaf(), either({ go: home }, { go: readAndGo }));
    // @ts-expect-error nor when one may take the place of the other
    handleNavigations(Leaf(), either({ go: home }, { go: home, more: home }));
    // @ts-expect-error nor when it may be missing
    handleNavigations(Leaf(), flag ? other : undefined);
  });
  it('is refused on a route', () => {
    const all = { go: home, more: home };
    const allByService = { go: readAndGo, more: home };
    // @ts-expect-error one table only
    craftRoute('t', { ...page, handleNavigations: either(all, allByService) });
    // @ts-expect-error nor beside an empty one
    craftRoute('t', { ...page, handleNavigations: either(all, empty) });
    // @ts-expect-error nor when it may be missing
    craftRoute('t', { ...page, handleNavigations: flag ? all : undefined });
    const Quiet = loadCraftComponent(async () => Root);
    // @ts-expect-error nor when nobody asks
    craftRoute('t', { ...Quiet, handleNavigations: either(empty, slow) });
    // @ts-expect-error nor written in place
    craftRoute('t', { ...Quiet, handleNavigations: flag ? { go: home } : {} });
    craftRoute('t', {
      ...Quiet,
      // @ts-expect-error nor written in place with other names
      handleNavigations: flag ? { go: readAndGo } : { more: home },
    });
    // @ts-expect-error nor in one form of the definition only
    craftRoute('t', { ...Quiet, ...either({ handleNavigations: slow }, {}) });
    const maybe: { handleNavigations?: typeof allByService } = {};
    // @ts-expect-error nor in a field that may be missing
    craftRoute('t', { ...Quiet, ...maybe });
  });
  it('is refused for new names', () => {
    const one = { go: 'exit' } as const;
    const two = { more: 'exit' } as const;
    // @ts-expect-error one table only
    Leaf().pipe(renameNavigations(either(one, two)));
    // @ts-expect-error nor beside an empty one
    Leaf().pipe(renameNavigations(either(one, empty)));
    // @ts-expect-error nor when both have the same names
    Leaf().pipe(renameNavigations(either(one, { go: 'leave' } as const)));
    // @ts-expect-error nor a choice between two pipes
    Leaf().pipe(either(renameNavigations(one), renameNavigations(two)));
  });
});

describe('a table nobody could check, above a route that answers', () => {
  const answered = { go: home, more: home };

  it('is refused for a dictionary that expects other data', () => {
    const bySku: Record<string, (data: { sku: number }) => Home> = {
      go: ({ sku }) => (sku.toFixed() ? home() : home()),
    };
    const Page = craftComponent('DictionaryPage', () =>
      // @ts-expect-error the link gives no sku
      handleNavigations(Leaf(), bySku),
    );
    craftRoutes('dictionary', [
      craftRoute('t', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: answered,
      }),
    ]);
  });
  it('is refused for a choice that hides a service', () => {
    const byService = { go: readAndGo };
    const simple = { more: home };
    const choose = (service: boolean) => (service ? byService : simple);
    const Page = craftComponent('ChoicePage', () =>
      // @ts-expect-error one table or another
      handleNavigations(Leaf(), choose(true)),
    );
    // @ts-expect-error nor on the route
    craftRoute('t', { ...page, handleNavigations: choose(true) });
    void Page;
  });
});

describe('a choice TypeScript reduces to an empty table', () => {
  // `cond ? { go } : {}` between two constants has the type `{}`: the names are
  // already lost when the check runs.
  const slow = { go: waitAndGo };
  const empty = {};
  const choose = (condition: boolean) => (condition ? slow : empty);

  it('is refused in a component where a link asks', () => {
    // @ts-expect-error the types see no name in this table
    handleNavigations(Leaf(), choose(true));
  });
  it('is refused on a route whose links, or those of its children, ask', () => {
    // @ts-expect-error the names of the page are missing
    craftRoute('t', { ...page, handleNavigations: choose(true) });
    const { risingRoutes } = craftRoutes('rising', [
      craftRoute('c', {
        ...page,
        handleNavigations: { go: parentRoute, more: parentRoute },
      }),
    ]);
    const children = { loadChildren: async () => risingRoutes.toRoutes() };
    // @ts-expect-error the types see no name in this table
    craftRoute('t', { ...children, handleNavigations: choose(true) });
  });
  it('is refused for new names', () => {
    const one = { go: 'exit' } as const;
    // @ts-expect-error the types see no name in this table
    Leaf().pipe(renameNavigations(flag ? one : empty));
  });
});

describe('a name that may be missing', () => {
  it('goes on rising, and its answer is checked', () => {
    const maybe: { readonly go?: typeof readAndGo } = {};
    const Maybe = craftComponent('MaybeAnswer', () =>
      handleNavigations(Leaf(), maybe),
    );
    expectTypeOf<keyof CraftNavigationsOf<typeof Maybe>>().toEqualTypeOf<
      'go' | 'more'
    >();
    const { maybeRoutes } = craftRoutes('maybe', [
      craftRoute('t', {
        ...loadCraftComponent(async () => Maybe),
        handleNavigations: { go: home, more: home },
      }),
    ]);
    const config = app(maybeRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<'Missing provider for the Proof service in path: "t". Fix: withProviders(() => [provideProof()])'>();

    const wrongData: { go?: (data: { sku: number }) => Home } = {};
    // @ts-expect-error the link gives no sku
    handleNavigations(Leaf(), wrongData);
    const waits: { go?: typeof waitAndGo } = {};
    // @ts-expect-error This answer is synchronous.
    handleNavigations(Leaf(), waits);
    const hidden: { go?: CraftNavigationHandler<{ seq: number }> } = {};
    // @ts-expect-error nobody can check this answer
    handleNavigations(Leaf(), hidden);
    const unknownName: { stop?: typeof home } = {};
    // @ts-expect-error no link has this name
    handleNavigations(Leaf(), unknownName);
  });
  it('does the same on a route, for the links of its children', () => {
    const { childRoutes } = craftRoutes('child', [
      craftRoute('c', {
        ...page,
        handleNavigations: { go: parentRoute, more: home },
      }),
    ]);
    const children = { loadChildren: async () => childRoutes.toRoutes() };
    const maybe: { go?: typeof readAndGo } = {};
    const { parentRoutes } = craftRoutes('parent', [
      craftRoute('t', { ...children, handleNavigations: maybe }),
    ]);
    const config = app(parentRoutes.toRoutes());
    expectTypeOf<
      Extract<CraftAppMissing<typeof config>, `Missing provider${string}`>
    >().toEqualTypeOf<'Missing provider for the Proof service in path: "t". Fix: withProviders(() => [provideProof()])'>();
    const wrongData: { go?: (data: { sku: number }) => Home } = {};
    // @ts-expect-error the link gives no sku
    craftRoute('t', { ...children, handleNavigations: wrongData });
    const waits: { go?: typeof waitAndGo } = {};
    // @ts-expect-error This answer is synchronous.
    craftRoute('t', { ...children, handleNavigations: waits });
  });
});

describe('a table the types can read', () => {
  const imported = {
    go: ({ seq }: { seq: number }) => (seq > 1 ? home() : home()),
    more: home,
  };
  const checked = { go: home, more: readAndGo } satisfies Record<
    string,
    CraftNavigationHandler<never>
  >;
  const tableOf = <Answer extends () => Home>(answer: Answer) => ({
    go: answer,
    more: answer,
  });

  it('is accepted in a component and on a route', () => {
    handleNavigations(Leaf(), imported);
    handleNavigations(Leaf(), checked);
    handleNavigations(Leaf(), tableOf(home));
    handleNavigations(div('No link'), {});
    handleNavigations(Leaf(), {
      go: ({ seq }) => {
        expectTypeOf(seq).toEqualTypeOf<42>();
        return flag ? home() : { to: 'table-home' };
      },
    });
    handleNavigations(Leaf(), { go: () => (flag ? home() : readAndGo()) });
    craftRoute('t', { ...page, handleNavigations: imported });
    craftRoute('t', { ...page, handleNavigations: checked });
    craftRoute('t', { ...page, handleNavigations: tableOf(home) });
    craftRoute('t', {
      ...loadCraftComponent(async () => Root),
      handleNavigations: {},
    });
  });
  it('is accepted for new names', () => {
    const names = { go: 'exit' } as const;
    Leaf().pipe(renameNavigations(names));
    Leaf().pipe(renameNavigations({ go: flag ? 'exit' : 'leave' }));
  });
});
