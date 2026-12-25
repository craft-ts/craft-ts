import { describe, it } from 'vitest';
import { Equal, Expect } from 'test-type';
import {
  type AssertCraftRouteRegistry,
  type CraftRouteRegistry,
  type CraftRouteRegistryMismatch,
  craftRoutes,
} from './craft-routes';
import {
  viewTransitionPayload,
  type ViewTransitionPayloadDef,
} from './craft-view-transition';
import { pathParams } from './path-params';
import { queryParamCodec } from './query-param-codecs';
import { queryParams } from './query-params';

class Page {}

const filters = queryParams('filters', {
  state: { page: { codec: queryParamCodec.index(), fallbackValue: 0 } },
});
const userId = pathParams('userId', {
  codec: {
    decode: (value: string) => Number(value),
    encode: (value: number) => `${value}`,
  },
});

const { registryRoutes } = craftRoutes('registry', [
  { path: '', component: Page },
  { path: 'search', component: Page, queryParams: [filters] },
  { path: 'users/:userId', component: Page, pathParams: { userId } },
  {
    path: 'photo',
    component: Page,
    withLoaderViewTransitionImage: viewTransitionPayload<{ name: string }>(),
  },
]);
type Declared = typeof registryRoutes.META_PATHS;

type Path = '' | 'search' | 'users/:userId' | 'photo';
type Search = { queryParams: { page: string | number } };
type User = { pathParams: { readonly userId: typeof userId } };
type Photo = { viewTransition: ViewTransitionPayloadDef<{ name: string }> };
type Extras = { search: Search; 'users/:userId': User; photo: Photo };

type Mismatch<
  Paths extends string,
  Given extends Partial<Record<Paths, object>>,
> = CraftRouteRegistryMismatch<CraftRouteRegistry<Paths, Given>, Declared>;
type With<Changed> = Mismatch<Path, Omit<Extras, keyof Changed> & Changed>;

describe('CraftRouteRegistryMismatch', () => {
  it('accepts a registry stating every entry as declared', () => {
    type _Check = Expect<Equal<Mismatch<Path, Extras>, never>>;
    type _Asserted = AssertCraftRouteRegistry<Mismatch<Path, Extras>>;
  });

  it('names a path missing from the registry and an unknown one', () => {
    type _Missing = Expect<Equal<Mismatch<Exclude<Path, ''>, Extras>, ''>>;
    type _Unknown = Expect<Equal<Mismatch<Path | 'ghost', Extras>, 'ghost'>>;
  });

  it('names a path whose entry forgets metadata', () => {
    type _Check = Expect<
      Equal<Mismatch<Path, {}>, 'search' | 'users/:userId' | 'photo'>
    >;
  });

  it('names a path whose query params differ', () => {
    type _Type = Expect<
      Equal<With<{ search: { queryParams: { page: boolean } } }>, 'search'>
    >;
    type _Narrower = Expect<
      Equal<With<{ search: { queryParams: { page: number } } }>, 'search'>
    >;
    type _ExtraKey = Expect<
      Equal<
        With<{
          search: { queryParams: { page: string | number; tag?: string } };
        }>,
        'search'
      >
    >;
  });

  it('names a path whose path params or view transition differ', () => {
    type _Param = Expect<
      Equal<
        With<{ 'users/:userId': { pathParams: { userId: string } } }>,
        'users/:userId'
      >
    >;
    type _Transition = Expect<
      Equal<
        With<{
          photo: { viewTransition: ViewTransitionPayloadDef<{ name: number }> };
        }>,
        'photo'
      >
    >;
  });

  it('names a path keeping metadata its route no longer declares', () => {
    type _Check = Expect<Equal<With<{ '': Search }>, ''>>;
  });

  it('compares each entry of a path declared twice', () => {
    type Twice = readonly (
      | { path: '' }
      | { path: ''; queryParams: { a: string } }
    )[];
    type _Both = Expect<Equal<CraftRouteRegistryMismatch<Twice, Twice>, never>>;
    type _One = Expect<
      Equal<CraftRouteRegistryMismatch<CraftRouteRegistry<''>, Twice>, ''>
    >;
  });

  // A lazy mount and the page it loads at its own path, as `route split` writes.
  it('lets an entry cover the bare one another route declares at its path', () => {
    type Mounted = readonly ({ path: 'photo' } | ({ path: 'photo' } & Photo))[];
    type _Covered = Expect<
      Equal<
        CraftRouteRegistryMismatch<
          CraftRouteRegistry<'photo', { photo: Photo }>,
          Mounted
        >,
        never
      >
    >;
    type _Forgotten = Expect<
      Equal<
        CraftRouteRegistryMismatch<CraftRouteRegistry<'photo'>, Mounted>,
        'photo'
      >
    >;
  });
});
