# Port kitchen-sink (sous-ensemble TanStack Router)

Source : [TanStack/router `examples/react/kitchen-sink`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68/examples/react/kitchen-sink) et les exemples `deferred-data`, `authenticated-routes`, `search-validator-adapters`.

| Source (TanStack Router) | CraftTS | Test |
|---|---|---|
| `createRootRoute` + `<Outlet/>` | `CraftRouterOutlet` dans la coquille | KS-01 |
| `notFoundComponent` | route `**` | KS-01 |
| `<Link to=… params=…>` | `CraftRouterLink` (cible dynamique castée, cf. F-17/typage) | KS-01, KS-03 |
| `validateSearch` (zod) + `fallback` | `queryParams` avec `codec` et `fallbackValue` | KS-02, KS-03 |
| `useSearch` / `navigate({ search })` | `patch` d’une insertion `queryParams` | KS-03 |
| `loader` + `pendingComponent`, `pendingMs`/`pendingMinMs` | `holdUntil` (la route nomme la query qu’elle attend), `pendingComponent: craftRouteTarget`, `stayMs`/`blankMs` | KS-04 |
| `defer` + `<Await>` | `deferNode` | KS-04 |
| `beforeLoad` + `redirect` (authenticated-routes) | `canActivate` + `craftException` + `craftExceptionHandler` | KS-05, KS-06 |
| redirection de retour `?redirect=` | `attemptedUrl` du handler d’exception (F-18) | KS-07 |

Non portés : mutations de factures, blocage de navigation (F-11), précharge (F-13), restauration du scroll (F-12).
