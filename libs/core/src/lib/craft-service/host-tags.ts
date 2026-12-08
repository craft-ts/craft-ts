/**
 * Host tags and track tags: the tokens, yields and providers that tag an
 * injector with the host that owns it.
 */

import {
  CraftInjector,
  inject,
  CraftToken,
  type Provider,
} from '../host/craft-compat';
import { SERVICE_YIELD_REQUEST_MARKER } from '../craft-generator-runtime';
import type { ConcreteServiceScope } from '../craft-service.shared';

export interface CraftTrackTags {}

export type TrackTag = CraftTrackTags extends {
  Tags: readonly (infer Tag)[];
}
  ? Tag & string
  : never;

export const ɵHOST_TAG_LIST = new CraftToken<readonly string[]>('HostTagList', {
  providedIn: 'root',
  factory: () => [],
});

export const ɵTRACK_TAGS_LIST = new CraftToken<readonly TrackTag[]>(
  'TrackTagsList',
  {
    providedIn: 'root',
    factory: () => [] as const,
  },
);
export const NO_HOST_TAGS: readonly string[] = [];

export function ɵprovideTrackTags(tags: readonly TrackTag[]): Provider[] {
  return [
    {
      provide: ɵTRACK_TAGS_LIST,
      useFactory: () => {
        const parentTags =
          inject(ɵTRACK_TAGS_LIST, {
            optional: true,
            skipSelf: true,
          }) ?? [];

        return [...parentTags, ...tags] as readonly TrackTag[];
      },
    },
  ];
}

export function ɵinjectTrackTags(): readonly TrackTag[] {
  return inject(ɵTRACK_TAGS_LIST);
}

export type ɵHostTagYield = Readonly<{
  [SERVICE_YIELD_REQUEST_MARKER]: true;
  providedIn: 'function';
  resolve: (
    injector: CraftInjector,
    hostScope: ConcreteServiceScope,
  ) => readonly string[];
}>;

export function* ɵHostTag(): Generator<
  ɵHostTagYield,
  readonly string[],
  unknown
> {
  return (yield {
    [SERVICE_YIELD_REQUEST_MARKER]: true,
    providedIn: 'function',
    resolve: (injector) => injector.get(ɵHOST_TAG_LIST),
  }) as readonly string[];
}

export type ɵTrackTagsYield = Readonly<{
  [SERVICE_YIELD_REQUEST_MARKER]: true;
  providedIn: 'function';
  resolve: (
    injector: CraftInjector,
    hostScope: ConcreteServiceScope,
  ) => readonly TrackTag[];
}>;

export function* ɵTrackTags(): Generator<
  ɵTrackTagsYield,
  readonly TrackTag[],
  unknown
> {
  return (yield {
    [SERVICE_YIELD_REQUEST_MARKER]: true,
    providedIn: 'function',
    resolve: (injector) => injector.get(ɵTRACK_TAGS_LIST),
  }) as readonly TrackTag[];
}

/**
 * The tag list a host named under `injector` carries: the node chain's tags,
 * the tags only its environment chain knows (route-level providers shadowed by
 * a parent component providing the same token) inserted before the current
 * component's tag, then the host's own tag. Semantic order is kept: parent
 * components → route → current component → host.
 *
 * `resolveHostTag` runs after the parent tags are read, so an ordinal it draws
 * keeps the order a tagged injector would have produced. Shared by
 * `ɵcreateHostTaggedInjector` and the hosts that report tags without needing
 * a scope of their own (plain `craftEffect` bodies).
 */
export function ɵmergeHostTags(
  injector: CraftInjector,
  resolveHostTag: () => string,
): readonly string[] {
  const ownerTags = ɵhostOwnerTags(injector);
  return [...ownerTags, resolveHostTag()];
}

/**
 * {@link ɵmergeHostTags} without the host's own tag: what every host named
 * under `injector` carries before its own. The array may be the injector's
 * tag list itself: read it, do not change it.
 */
export function ɵhostOwnerTags(injector: CraftInjector): readonly string[] {
  const nodeTags = injector.get(ɵHOST_TAG_LIST, []);

  let envOnlyTags: readonly string[] = [];
  const associatedEnvInjector = injector.get(CraftInjector, null);
  // An environment injector is its own environment: it has no other tags.
  if (associatedEnvInjector && associatedEnvInjector !== injector) {
    const envTags = associatedEnvInjector.get(ɵHOST_TAG_LIST, null) ?? [];
    if (envTags !== nodeTags) {
      envOnlyTags = envTags.filter((t) => !nodeTags.includes(t));
    }
  }

  if (envOnlyTags.length === 0) return nodeTags;
  return nodeTags.length > 0
    ? [...nodeTags.slice(0, -1), ...envOnlyTags, nodeTags[nodeTags.length - 1]]
    : envOnlyTags;
}
