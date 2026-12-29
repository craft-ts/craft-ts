// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region route-params
import {
  bootstrapCraft,
  CraftRouterOutlet,
  craftComponent,
  heading,
  loadCraftComponent,
  provideCraftRootComponent,
} from '@craft-ts/component';
import {
  craftAppConfig,
  craftComputed,
  craftRoute,
  craftRoutes,
  craftService,
  pathParams,
  provideCraftRouter,
  queryParams,
  withProviders,
} from '@craft-ts/core';

const pageCodec = {
  decode: (raw: string) => (/^[1-9]\d*$/.test(raw) ? Number(raw) : 1),
  encode: (page: number) => String(page),
};

function _contactsQueryParamsDefinitionType() {
  return queryParams('contacts', {
    state: { page: { fallbackValue: 1, codec: pageCodec } },
  });
}
type ContactsQueryParamsDefinition = ReturnType<
  typeof _contactsQueryParamsDefinitionType
>;

// The route owns these keys: `navigate({ to: 'contacts', queryParams: { page } })` is typed by them.
export const userIdPathParam = pathParams('userId');
const appRouteResult = craftRoutes('app', [
  craftRoute('contacts/:userId', {
    ...loadCraftComponent(async () =>
      craftComponent('ContactsPage', () => heading(Directory.title)).pipe(
        withProviders(() => [provideDirectory()]),
      ),
    ),
    queryParams: [
      queryParams('contacts', {
        state: { page: { fallbackValue: 1, codec: pageCodec } },
      }),
    ],
    pathParams: { userId: userIdPathParam },
  }),
]);
export const appRoutes = appRouteResult.appRoutes;
export const ContactsQueryParams: ContactsQueryParamsDefinition =
  appRouteResult.ContactsQueryParams;

// A service of the page reads what its route provides: no abstract service, no bridge.
export const { Directory, provideDirectory } = craftService(
  { name: 'Directory', providedIn: 'toProvide' },
  function* () {
    // Resolving route providers can instantiate their declared state, so keep
    // this outside craftComputed even though its reader is only used there.
    const address = yield* ContactsQueryParams();
    const userId = yield* userIdPathParam();
    yield* craftComputed('title', function* () {
      return `Page ${String(yield* address.page())} of ${yield* userId()}`;
    });
  },
);

// The start call checks the list: a page reading a definition its route does not
// declare is a compile error there.
export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    provideCraftRootComponent(craftComponent('App', () => CraftRouterOutlet())),
    provideCraftRouter(appRoutes.toRoutes()),
  ]),
);
export const start = () => bootstrapCraft({ config: appConfig });
// #endregion route-params

afterEach(() => document.body.replaceChildren());

describe('guide/routing/route-providers.md #route-params', () => {
  it('reads the query params and the path param of the route that declares them', async () => {
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(appRoutes.toRoutes()) as never,
    });
    const router = rendered.injector.run(() => ɵinjectCraftRouterRuntime());
    await router?.navigateByUrl('/contacts/42?page=3');
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(document.body.textContent).toBe('Page 3 of 42');
  });
});
