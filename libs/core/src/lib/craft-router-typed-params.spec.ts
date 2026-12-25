// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  type AnyCraftException,
  craftException,
  isCraftException,
} from './craft-exception';
import { craftExceptionOutcomeApi } from './craft-route-exceptions';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { craftRoutes } from './craft-routes';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { pathParams } from './path-params';

class Page {}

const numberCodec = {
  decode: (value: string) => Number(value),
  encode: (value: number) => `n-${value}`,
};

const { typedParamsRoutes } = craftRoutes('typedParams', [
  {
    path: 'typed-users/:userId',
    component: Page,
    pathParams: { userId: pathParams('userId', { codec: numberCodec }) },
    loadChildren: () =>
      Promise.resolve(
        craftRoutes('typedParamsUser', [{ path: 'edit', component: Page }])
          .typedParamsUserRoutes,
      ),
  },
  {
    path: 'typed-teams/:teamId/members/:memberId',
    component: Page,
    pathParams: {
      memberId: pathParams('memberId', { codec: numberCodec }),
    },
  },
  {
    // `pathParams` cannot be declared on an optional segment itself.
    path: 'typed-docs/:docId/:page?',
    component: Page,
    pathParams: { docId: pathParams('docId', { codec: numberCodec }) },
  },
  {
    path: 'typed-plain/:slug',
    component: Page,
    pathParams: { slug: pathParams('slug') },
  },
  {
    path: 'typed-fallback/:count',
    component: Page,
    pathParams: { count: pathParams('count', { fallbackValue: 0 }) },
  },
  {
    path: 'typed-strict/:id',
    component: Page,
    pathParams: {
      id: pathParams('id', {
        codec: {
          decode: (value: string) => Number(value),
          encode: (value: number): string | AnyCraftException =>
            value < 0
              ? craftException(
                  { _tag: 'NEGATIVE_ID', scope: 'serialize' },
                  { value },
                )
              : String(value),
        },
      }),
    },
  },
]);

declare module './craft-router' {
  interface CraftRouterRoutesRegistry {
    TypedParams: typeof typedParamsRoutes.META_PATHS;
  }
}

function setup() {
  CraftTestBed.configureTestingModule({
    providers: [provideCraftRouter(typedParamsRoutes.toRoutes())],
  });
  return CraftTestBed.runInCraftContext(() => craftUse(CraftRouter()));
}

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/');
});

describe('typed path params in links', () => {
  it('takes the decoded value on a parent and on its child route', () => {
    const router = setup();

    expect(
      router.serializeUrl(
        router.createUrlTree({
          to: 'typed-users/:userId',
          params: { userId: 1 },
        }),
      ),
    ).toBe('/typed-users/n-1');
    expect(
      router.serializeUrl(
        router.createUrlTree({
          to: 'typed-users/:userId/edit',
          params: { userId: 2 },
        }),
      ),
    ).toBe('/typed-users/n-2/edit');
  });

  it('keeps a param without codec as a string next to a decoded one', () => {
    const router = setup();

    expect(
      router.serializeUrl(
        router.createUrlTree({
          to: 'typed-teams/:teamId/members/:memberId',
          params: { teamId: 'core', memberId: 3 },
        }),
      ),
    ).toBe('/typed-teams/core/members/n-3');
    expect(
      router.serializeUrl(
        router.createUrlTree({
          to: 'typed-plain/:slug',
          params: { slug: 'hello' },
        }),
      ),
    ).toBe('/typed-plain/hello');
  });

  it('keeps an optional segment a string beside a decoded param', () => {
    const router = setup();

    expect(
      router.serializeUrl(
        router.createUrlTree({
          to: 'typed-docs/:docId/:page?',
          params: { docId: 4, page: '2' },
        }),
      ),
    ).toBe('/typed-docs/n-4/2');
  });

  it('writes a string for a typed value without codec', () => {
    const router = setup();

    expect(
      router.serializeUrl(
        router.createUrlTree({
          to: 'typed-fallback/:count',
          params: { count: 0 },
        }),
      ),
    ).toBe('/typed-fallback/0');
  });

  it('throws the encode error when encode returns an exception', () => {
    const router = setup();
    let thrown: unknown;

    try {
      router.createUrlTree({ to: 'typed-strict/:id', params: { id: -1 } });
    } catch (error) {
      thrown = error;
    }

    expect(isCraftException(thrown)).toBe(true);
    expect(thrown).toMatchObject({ _tag: 'PathParamEncodeError' });
  });

  it('takes the decoded value through navigate and redirectTo', async () => {
    const router = setup();

    await router.navigate({ to: 'typed-users/:userId', params: { userId: 5 } });
    expect(router.url).toBe('/typed-users/n-5');

    await router.navigateByUrl({
      to: 'typed-users/:userId/edit',
      params: { userId: 6 },
    });
    expect(router.url).toBe('/typed-users/n-6/edit');

    const outcome = CraftTestBed.runInCraftContext(() =>
      craftUse(
        craftExceptionOutcomeApi.redirectTo({
          to: 'typed-users/:userId',
          params: { userId: 7 },
        }),
      ),
    );
    expect(String(outcome.target)).toBe('/typed-users/n-7');
  });

  it('refuses a string where the route decodes a number', () => {
    const refused = () => {
      const router = setup();

      // @ts-expect-error the codec decodes a number
      router.createUrlTree({
        to: 'typed-users/:userId',
        params: { userId: 'abc' },
      });
      // @ts-expect-error the codec is inherited from the parent route
      router.navigate({
        to: 'typed-users/:userId/edit',
        params: { userId: 'abc' },
      });
      // @ts-expect-error the codec decodes a number
      router.navigateByUrl({
        to: 'typed-users/:userId',
        params: { userId: '1' },
      });
      // @ts-expect-error the codec decodes a number
      craftExceptionOutcomeApi.redirectTo({
        to: 'typed-users/:userId',
        params: { userId: 'abc' },
      });
      // @ts-expect-error teamId has no codec and stays a string
      router.createUrlTree({
        to: 'typed-teams/:teamId/members/:memberId',
        params: { teamId: 1, memberId: 3 },
      });
      router.createUrlTree({
        to: 'typed-teams/:teamId/members/:memberId',
        // @ts-expect-error memberId decodes a number
        params: { teamId: 'core', memberId: '3' },
      });
      router.createUrlTree({
        to: 'typed-docs/:docId/:page?',
        // @ts-expect-error the optional segment has no codec, a string
        params: { docId: 4, page: 2 },
      });
      router.createUrlTree({
        to: 'typed-plain/:slug',
        // @ts-expect-error no codec, a string
        params: { slug: 1 },
      });
    };

    expect(refused).toBeTypeOf('function');
  });
});
