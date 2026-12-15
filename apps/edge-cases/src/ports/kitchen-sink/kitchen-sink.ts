/**
 * Sous-ensemble du kitchen-sink de TanStack Router, en CraftTS.
 * Source : https://github.com/TanStack/router/tree/main/examples/react/kitchen-sink
 * (+ deferred-data, authenticated-routes, search-validator-adapters).
 * Le tableau « source → CraftTS » est dans README.md.
 */
import {
  CraftRouterOutlet,
  a,
  craftComponent,
  deferNode,
  div,
  forNode,
  h2,
  input,
  li,
  loadCraftComponent,
  nav,
  p,
  ul,
  type Input,
} from '@craft-ts/component';
import {
  CraftRouterLink,
  craftException,
  craftExceptionHandler,
  craftExpose,
  craftMethod,
  craftRoute,
  craftRouteTarget,
  craftRoutes,
  craftService,
  craftSignal,
  craftSleep,
  pathParams,
  query,
  queryParams,
  withProviders,
} from '@craft-ts/core';

export type Invoice = { readonly id: string; readonly title: string };
export const INVOICES: readonly Invoice[] = [
  { id: '1', title: 'Invoice alpha' },
  { id: '2', title: 'Invoice beta' },
  { id: '3', title: 'Invoice gamma' },
];

/** Session simulée : le seul état partagé entre le guard et la page de connexion. */
export const session = craftSignal<{ user: string } | undefined>(undefined);

const intCodec = {
  decode: (value: string) => {
    const n = Number.parseInt(value, 10);
    if (Number.isNaN(n) || n < 1) throw new Error('page invalide');
    return n;
  },
  encode: (value: number) => String(value),
};

// --- /invoices : search typé (filter, page) --------------------------------
const { InvoiceSearchView, provideInvoiceSearchView } = craftService(
  { name: 'invoiceSearchView', providedIn: 'toProvide' },
  function* () {
    const search = yield* queryParams('invoiceSearch', {
      state: {
        filter: { fallbackValue: '', codec: { decode: (v: string) => v, encode: (v: string) => v } },
        page: { fallbackValue: 1, codec: intCodec },
      },
    }, function* ({ state, patch }) {
      yield* craftMethod('setFilter', function* (value: string) {
        yield* patch({ ...(yield* state()), filter: value });
      });
    });
    yield* craftExpose('filter', search.filter);
    yield* craftExpose('page', search.page);
    yield* craftExpose('setFilter', search.setFilter);
  },
);

const InvoicesPage = craftComponent('KsInvoices', function* () {
  const { filter, page, setFilter } = yield* InvoiceSearchView();
  const visible = function* () {
    const needle = (yield* filter()).toLowerCase();
    return INVOICES.filter((invoice) => invoice.title.toLowerCase().includes(needle));
  };
  return div({ 'data-page': 'invoices' }, [
    h2('Invoices'),
    input({
      type: 'search',
      'aria-label': 'filter',
      value: filter,
      input: (event) => setFilter(event.currentTarget.value),
    }),
    p({ class: 'page' }, function* () {
      return `page ${yield* page()}`;
    }),
    ul(
      forNode(visible, { track: (invoice: Invoice) => invoice.id }, (invoice) =>
        li([
          a({ 'data-invoice': function* () { return (yield* invoice()).id; } }, function* () {
            return (yield* invoice()).title;
          }).pipe(
            CraftRouterLink(function* () {
              return { to: 'invoices/:invoiceId', params: { invoiceId: (yield* invoice()).id } } as never;
            }),
          ),
        ]),
      ),
    ),
  ]);
}).pipe(withProviders(() => [provideInvoiceSearchView()]));

// --- /invoices/:invoiceId : loader + données différées ----------------------
export const activityGate = { promise: Promise.resolve('3 events'), reset(value: Promise<string>) { this.promise = value; } };

const InvoicePage = craftComponent('KsInvoice', function* (props: { invoiceId: Input<string> }) {
  return div({ 'data-page': 'invoice' }, [
    h2(function* () {
      const id = yield* props.invoiceId();
      return INVOICES.find((invoice) => invoice.id === id)?.title ?? 'not found';
    }),
    deferNode(() => activityGate.promise, {
      trigger: 'immediate',
      loading: () => p({ class: 'activity-skeleton' }, 'activity…'),
      resolve: (value: string) => p({ class: 'activity' }, value),
    }),
  ]);
});

const InvoicePending = craftComponent('KsInvoicePending', () => p({ 'data-page': 'pending' }, 'loading invoice…'));


// --- authenticated-routes ----------------------------------------------------
const lazyPage = (component: unknown) => loadCraftComponent(async () => component as never);
const Login = craftComponent('KsLogin', () => p({ 'data-page': 'login' }, 'please log in'));
const Secret = craftComponent('KsSecret', () => p({ 'data-page': 'secret' }, 'secret area'));
const Home = craftComponent('KsHome', () =>
  div({ 'data-page': 'home' }, [
    nav([a('Invoices').pipe(CraftRouterLink({ to: 'invoices' }))]),
    p('welcome'),
  ]),
);
const NotFound = craftComponent('KsNotFound', () => p({ 'data-page': 'not-found' }, 'not found'));

// --- /invoices/:invoiceId : le loader de la page, nommé par la route --------
// Équivalent du `loader` TanStack : une query lente que la route attend
// (`holdUntil`) et que la page lit déjà réglée.
const { InvoiceLoader } = craftService(
  { name: 'InvoiceLoader', providedIn: 'global' },
  function* () {
    yield* query('invoiceLoader', {
      params: () => true,
      loader: function* () {
        yield* craftSleep(400);
        return true;
      },
    });
  },
);

export const { kitchenSinkRoutes } = craftRoutes('kitchenSink', [
  craftRoute('', { ...loadCraftComponent(async () => Home) }),
  craftRoute('invoices', { ...loadCraftComponent(async () => InvoicesPage) }),
  craftRoute('invoices/:invoiceId', {
    ...lazyPage(InvoicePage),
    pathParams: { invoiceId: pathParams('invoiceId') },
    pendingComponent: craftRouteTarget(InvoicePending as never),
    stayMs: 50,
    blankMs: 50,
    holdUntil: function* () {
      return (yield* InvoiceLoader()).invoiceLoader;
    },
  }),
  craftRoute('login', { ...loadCraftComponent(async () => Login) }),
  craftRoute(
    'secret',
    {
      ...loadCraftComponent(async () => Secret),
      canActivate: function* () {
        return session() ? true : craftException({ _tag: 'NOT_AUTHENTICATED' });
      },
    },
    {
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ attemptedUrl, redirectUrl }) {
        return redirectUrl(`/login?redirect=${encodeURIComponent(attemptedUrl)}`);
      }),
    },
  ),
  craftRoute('**', { ...loadCraftComponent(async () => NotFound) }),
]);
void CraftRouterOutlet;
