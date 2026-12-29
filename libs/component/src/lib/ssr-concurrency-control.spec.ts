import {
  CraftActivatedRoute,
  craftAwait,
  craftComputed,
  craftException,
  craftExceptionHandler,
  craftExpose,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  query,
  settled,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { slotted } from './async-slot.fixture';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

/**
 * Concurrency control: many requests on one configuration, every wait released
 * in a shuffled order. A visitor token is `ZQ07Q`; no page may carry the token
 * of another request.
 */
const waiting = new Map<string, (() => void)[]>();
const stopAt = (name: string) =>
  new Promise<void>((release) => {
    waiting.set(name, [...(waiting.get(name) ?? []), release]);
  });
const waitAt = (name: string) =>
  craftAwait(stopAt(name)) as unknown as Generator<never, void, unknown>;

function* visitorPage(label: string, visitor: () => string) {
  const orders = yield* query('orders', {
    params: visitor,
    loader: async ({ params }) => {
      await stopAt(`page:${params}`);
      return `orders of ${params}`;
    },
  });
  // Same params for every visitor: a cache shared by requests would show here.
  const mine = yield* query('mine', {
    params: () => 'me',
    loader: async () => {
      const owner = visitor();
      await stopAt(`mine:${owner}`);
      return `mine is ${owner}`;
    },
  });
  const loaded = yield* craftComputed('loaded', function* () {
    return `${yield* settled(orders)} / ${yield* settled(mine)}`;
  });
  return div([
    slotted(
      asyncStateNode(orders, {
        loading: () => p('loading'),
        reloading: () => p('loading'),
      }),
    ),
    slotted(
      asyncStateNode(mine, {
        loading: () => p('loading'),
        reloading: () => p('loading'),
      }),
    ),
    p(() => `${label} ${visitor()}`),
    div([
      p(function* () {
        return String(yield* loaded());
      }),
    ]).pipe(pendingNode({ ssr: 'block' })),
  ]);
}

const tokenOf = (route: {
  readonly queryParams: Readonly<Record<string, unknown>>;
}) => String(route.queryParams['visitor']);

const App = craftComponent('CtlApp', () => div([CraftRouterOutlet()]));

const { CtlBasket } = craftService(
  { name: 'CtlBasket', providedIn: 'global' },
  function* () {
    const box = { owner: 'nobody' };
    yield* craftExpose('box', box);
  },
);

let sessions = 0;
const token = (index: number) => `ZQ${String(index).padStart(2, '0')}Q`;
const { CtlSession } = craftService(
  { name: 'CtlSession', providedIn: 'global' },
  function* () {
    yield* craftExpose('visitor', token(50 + sessions++));
  },
);

const Account = craftComponent('CtlAccount', function* () {
  const user = yield* CtlGuardedAccountGuardedData();
  return yield* visitorPage('account of', () => user().visitor);
});
const Profile = craftComponent('CtlProfile', function* () {
  const route = yield* CraftActivatedRoute();
  return yield* visitorPage('profile of', () =>
    String(route.snapshot.params['visitor']),
  );
});
const Basket = craftComponent('CtlBasketPage', function* () {
  const { box } = yield* CtlBasket();
  const route = yield* CraftActivatedRoute();
  box.owner = String(route.snapshot.queryParams['visitor']);
  return yield* visitorPage('basket of', () => box.owner);
});
const Matched = craftComponent('CtlMatched', function* () {
  const route = yield* CraftActivatedRoute();
  return yield* visitorPage('matched', () =>
    String(route.snapshot.queryParams['visitor']),
  );
});
const Blocked = craftComponent('CtlBlocked', function* () {
  const blocked =
    injectCtlRefusedVisitorBlockedException() as unknown as () => {
      payload: { visitor: string };
    } | null;
  return yield* visitorPage(
    'blocked',
    () => blocked()?.payload.visitor ?? 'nobody',
  );
});

// Routes and components chosen at load time. A loader sees no request, so a
// counter gives each call its own token, as the session does.
let lazyLoads = 0;
let chosenLoads = 0;
const fixedPage = (label: string, own: string) =>
  craftComponent(`CtlFixed${own}`, function* () {
    return yield* visitorPage(label, () => own);
  });
const lazyPages = Array.from({ length: 4 }, (_, i) =>
  fixedPage('lazy page of', token(60 + i)),
);
const chosenPages = Array.from({ length: 4 }, (_, i) =>
  fixedPage('chosen page of', token(70 + i)),
);
const SharedAccount = craftComponent('CtlSharedAccount', function* () {
  const user = yield* CtlSharedAccountGuardedData();
  return yield* visitorPage('shared account of', () => user().visitor);
});
const { ctlSharedRoutes, CtlSharedAccountGuardedData } = craftRoutes(
  'ctlShared',
  [
    craftRoute('account', {
      loadComponent: async (): Promise<never> => SharedAccount as never,
      canActivate: function* (route) {
        const visitor = tokenOf(route);
        yield* waitAt(`guard:${visitor}`);
        return { visitor };
      },
    }),
  ],
);

const {
  ctlRoutes,
  CtlGuardedAccountGuardedData,
  injectCtlRefusedVisitorBlockedException,
} = craftRoutes('ctl', [
  craftRoute('guarded-account', {
    loadComponent: async (): Promise<never> => Account as never,
    canActivate: function* (route) {
      const visitor = tokenOf(route);
      yield* waitAt(`guard:${visitor}`);
      return { visitor };
    },
  }),
  craftRoute(
    'refused',
    {
      component: craftComponent('CtlRefused', () => p('never')),
      canActivate: function* (route: {
        readonly queryParams: Readonly<Record<string, unknown>>;
      }) {
        const visitor = tokenOf(route);
        yield* waitAt(`guard:${visitor}`);
        return craftException({ _tag: 'VISITOR_BLOCKED' }, { visitor });
      },
    },
    {
      VISITOR_BLOCKED: craftExceptionHandler(function* ({ renderComponent }) {
        return renderComponent({ component: Blocked as never });
      }),
    },
  ),
  craftRoute('basket', {
    component: Basket,
    canActivate: function* (route) {
      const visitor = tokenOf(route);
      yield* waitAt(`guard:${visitor}`);
      return true;
    },
  }),
  craftRoute('matched', {
    component: Matched,
    canActivate: function* (route) {
      const visitor = tokenOf(route);
      yield* waitAt(`guard:${visitor}`);
      return true;
    },
  }),
  craftRoute('lazy', {
    loadChildren: async () => {
      const index = lazyLoads++;
      await stopAt(`children:${index}`);
      return craftRoutes('ctlLazyPages', [
        { path: 'page', component: lazyPages[index]! },
      ]).ctlLazyPagesRoutes;
    },
  }),
  craftRoute('chosen', {
    loadComponent: async (): Promise<never> => {
      const index = chosenLoads++;
      await stopAt(`component:${index}`);
      return chosenPages[index] as never;
    },
  }),
  craftRoute('shared', {
    loadChildren: async () => {
      await stopAt('children:shared');
      return ctlSharedRoutes;
    },
  }),
  // Last: it matches any single segment.
  craftRoute(':visitor', {
    component: Profile,
    canActivate: function* (route) {
      const visitor = String(route.params['visitor']);
      yield* waitAt(`guard:${visitor}`);
      return true;
    },
  }),
]);

const TeamAccount = craftComponent('CtlTeamAccount', function* () {
  const user = yield* CtlTeamAccountGuardedData();
  return yield* visitorPage('team account of', () => user().visitor);
});
const TeamLayout = craftComponent('CtlTeamLayout', () =>
  div([CraftRouterOutlet()]),
);
const { ctlTeamRoutes, CtlTeamAccountGuardedData } = craftRoutes('ctlTeam', [
  craftRoute('account', {
    loadComponent: async (): Promise<never> => TeamAccount as never,
    canActivate: function* () {
      const { visitor } = yield* CtlSession();
      yield* waitAt(`guard:${visitor}`);
      return { visitor };
    },
  }),
]);
const { ctlParentRoutes } = craftRoutes('ctlParent', [
  craftRoute('team', {
    loadComponent: async () => TeamLayout as never,
    holdUntil: function* () {
      const { visitor } = yield* CtlSession();
      yield* waitAt(`team:${visitor}`);
      return [];
    },
    children: ctlTeamRoutes.toRoutes(),
  }),
]);

const config = uncheckedAppConfig({
  providers: [
    provideCraftRootComponent(App),
    provideCraftRouter([
      ...ctlRoutes.toRoutes(),
      ...ctlParentRoutes.toRoutes(),
    ]),
  ],
});

const KINDS = [
  { label: 'account of', url: (t: string) => `/guarded-account?visitor=${t}` },
  { label: 'blocked', url: (t: string) => `/refused?visitor=${t}` },
  { label: 'profile of', url: (t: string) => `/${t}` },
  { label: 'basket of', url: (t: string) => `/basket?visitor=${t}` },
  { label: 'matched', url: (t: string) => `/matched?visitor=${t}` },
  // Same URL for all of them: only the session tells them apart.
  { label: 'team account of', url: () => '/team/account', own: 'server' },
  { label: 'lazy page of', url: () => '/lazy/page', own: 'server' },
  { label: 'chosen page of', url: () => '/chosen', own: 'server' },
  {
    label: 'shared account of',
    url: (t: string) => `/shared/account?visitor=${t}`,
  },
];

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

describe('SSR concurrency control', () => {
  it.each([1, 2, 3, 7, 11, 23, 41, 97, 131, 977])(
    'keeps 36 overlapping requests apart (seed %i)',
    async (seed) => {
      waiting.clear();
      sessions = 0;
      lazyLoads = 0;
      chosenLoads = 0;
      const next = random(seed);
      let settledCount = 0;
      const requests = Array.from({ length: 36 }, (_, index) => ({
        index,
        kind: KINDS[index % KINDS.length]!,
      }));
      const all = Promise.all(
        requests.map(async ({ index, kind }) => {
          const result = await renderCraft({
            config,
            url: kind.url(token(index)),
            timeoutMs: 20_000,
            securityPolicy: { transfer: { mode: 'legacy' } },
          });
          settledCount++;
          return result;
        }),
      );
      // Kept handled while the driver releases the waits.
      all.catch(() => undefined);

      const turn = () => new Promise((done) => setTimeout(done, 0));
      // Every request is open before the first wait is released.
      const opened = () =>
        [...waiting]
          .filter(([key]) => /^(guard|team|children|component):/.test(key))
          .reduce((sum, [, releases]) => sum + releases.length, 0);
      for (let i = 0; i < 500 && opened() < 40; i++) await turn();
      expect(opened()).toBe(40);

      const idleSince = Date.now();
      while (settledCount < requests.length) {
        const names = [...waiting.keys()];
        if (names.length) {
          const name = names[Math.floor(next() * names.length)]!;
          const releases = waiting.get(name)!;
          releases.splice(Math.floor(next() * releases.length), 1)[0]!();
          if (!releases.length) waiting.delete(name);
        }
        if (next() < 0.5 || !names.length) await turn();
        if (Date.now() - idleSince > 25_000) break;
      }
      const results = await all;

      const serverTokens: string[] = [];
      results.forEach((result, index) => {
        const { kind } = requests[index]!;
        const shown = new RegExp(`${kind.label} (ZQ\\d\\dQ)`).exec(
          result.rootHtml,
        )?.[1];
        const fromServer = 'own' in kind;
        const own = fromServer ? shown : token(index);
        expect(shown, `${kind.label} #${index}: ${result.rootHtml}`).toBe(own);
        if (fromServer) serverTokens.push(own!);
        const snapshot = JSON.stringify(result.snapshot);
        expect(result.rootHtml).toContain(`orders of ${own}`);
        expect(result.rootHtml).toContain(`mine is ${own}`);
        expect(snapshot).toContain(`orders of ${own}`);
        for (const [where, text] of [
          ['rootHtml', result.rootHtml],
          ['html', result.html],
          ['snapshot', snapshot],
        ] as const) {
          const others = [...text.matchAll(/ZQ\d\dQ/g)]
            .map((match) => match[0])
            .filter((found) => found !== own);
          expect(others, `${where} of ${kind.label} #${index}`).toEqual([]);
        }
      });
      expect(serverTokens.length).toBe(12);
      expect(new Set(serverTokens).size).toBe(serverTokens.length);
    },
    40_000,
  );
});
