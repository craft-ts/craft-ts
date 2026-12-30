import type { ComponentDepsOf } from './branded-component/branded-component';
import {
  SERVICE_YIELD_REQUEST_MARKER,
  type RuntimePromiseAwaitRequest,
} from './craft-generator-runtime';
import type { ExtractCraftGenExceptions } from './craft-gen';
import {
  craftNodeDirective,
  type CraftNodeDirective,
} from './craft-node-directive';
import type { CraftRouter, CraftRouterLinkInput } from './craft-router';
import { ɵmountCraftRouterLink } from './craft-router-link-mount';
import {
  ɵinjectCraftHistory,
  ɵinjectCraftRouterRuntime,
} from './craft-router-tokens';
import type {
  ServiceTrackingMetadata,
  ServiceYieldRequest,
} from './craft-service';
import type { ConcreteServiceScope } from './craft-service.shared';
import type { AnyServiceTrackingMetadata } from './craft-service/service-types';
import {
  isCraftNotSettled,
  type CraftSettledExceptionsOf,
  type CraftSettledReplacedSourcesOf,
  type CraftWaitedSourcesOf,
} from './craft-settled';
import {
  CraftInjector,
  CraftToken,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { untracked } from './host/craft-signal';
import type { RuntimeTemporalAwaitRequest } from './temporal-runtime';
import { executeYieldable } from './yieldable';

// -----------------------------------------------------------------------------
// Answers
// -----------------------------------------------------------------------------

/** The answer that goes back to the previous page. See {@link historyBack}. */
export interface CraftHistoryBack {
  readonly kind: 'craft-history-back';
  /** Where the link points, and where it goes without a previous page. */
  readonly fallback: CraftRouterLinkInput;
}

/** What a route, or a component above the link, answers to a navigation. */
export type CraftNavigationAnswer = CraftRouterLinkInput | CraftHistoryBack;

/**
 * Answers a navigation with the browser's previous page. A link needs an
 * address, for a middle click, a crawler or a page opened from a mail: it
 * carries the one of `fallback`, which is also where a plain click goes when
 * no page of the application comes before this one.
 *
 * ```ts
 * handleNavigations: {
 *   back: () => historyBack({ fallback: { to: 'products' } }),
 * }
 * ```
 */
export function historyBack(options: {
  readonly fallback: CraftRouterLinkInput;
}): CraftHistoryBack {
  return { kind: 'craft-history-back', fallback: options.fallback };
}

/**
 * A child route's answer that leaves the navigation to the route above it. The
 * parent then answers for all its children, and the start of the application is
 * refused when no route above does.
 */
export const parentRoute = { kind: 'craft-parent-route' } as const;

export type CraftParentRouteAnswer = typeof parentRoute;

// -----------------------------------------------------------------------------
// The need, carried by the dependency maps
// -----------------------------------------------------------------------------

/**
 * The function that answers a navigation. Two links of the same name with
 * different data intersect their needs: TypeScript then gives the handler the
 * union of the data, and refuses one that only accepts part of it.
 */
export type CraftNavigationHandler<Data> = (
  data: Data,
) => CraftNavigationAnswer | Generator<unknown, CraftNavigationAnswer, never>;

/** What a service gives without being held first: `yield* Session.userId()`. */
type ShortcutRead<Yielded> =
  Yielded extends ServiceYieldRequest<
    ConcreteServiceScope,
    unknown,
    AnyServiceTrackingMetadata,
    string,
    infer Member
  >
    ? Member
    : never;

/**
 * What an answer, or a reaction of `navigateWhen`, reads and lets out, in each
 * form it may take: an address here, a generator there. `unknown` when its type
 * does not say.
 */
export type CraftAnswerYields<Handler> = Handler extends (
  data: never,
) => infer Answer
  ? Answer extends Generator<infer Yielded, unknown, never>
    ? Yielded
    : never
  : never;

/** The codes of the exceptions an answer lets out. */
type AnswerExceptionCodes<Yielded> = Extract<
  | ExtractCraftGenExceptions<Yielded>
  | CraftSettledExceptionsOf<ShortcutRead<Yielded>>,
  { readonly _tag: string }
>['_tag'];

/** The async sources without which an answer has nothing to say. */
type AnswerWaitedSources<Yielded> =
  | CraftWaitedSourcesOf<Yielded>
  | Exclude<
      CraftWaitedSourcesOf<ShortcutRead<Yielded>>,
      CraftSettledReplacedSourcesOf<ShortcutRead<Yielded>>
    >;

/** Why a function of the route that runs at once cannot do what it does. */
export type CraftSyncRefusal<
  Yielded,
  What extends string,
  Why extends string,
> = [
  Extract<Yielded, RuntimePromiseAwaitRequest | RuntimeTemporalAwaitRequest>,
] extends [never]
  ? [AnswerExceptionCodes<Yielded>] extends [never]
    ? never
    : `This ${What} lets the exception "${AnswerExceptionCodes<Yielded>}" out. Handle it here: read value() instead of settledValue(), or use catchTag`
  : `This ${What} is synchronous: ${Why}. Move craftAwait / craftSleep to a query of a service, and read it here`;

type AnswerRefusal<Yielded> = unknown extends Yielded
  ? 'The type of this answer hides what it reads: it could wait or fail. Write it without the annotation, or replace the annotation with "satisfies CraftNavigationHandler<…>"'
  : CheckedAnswerRefusal<Yielded>;

type CheckedAnswerRefusal<Yielded> = [
  CraftSyncRefusal<Yielded, 'answer', 'a link needs its address at once'>,
] extends [never]
  ? [AnswerWaitedSources<Yielded>] extends [never]
    ? never
    : `This answer waits for "${AnswerWaitedSources<Yielded>}", which may still be loading. Read value() instead of settledValue(), and answer for the missing value`
  : CraftSyncRefusal<Yielded, 'answer', 'a link needs its address at once'>;

/**
 * An answer gives an address at once; nobody is there to handle its exceptions,
 * nor to show that it waits. One that does neither meets what to do instead.
 *
 * One property per answer, read only when that answer is compared: looking at
 * them all to list the refused ones would open the type of the answers while
 * the routes, whose registry it reads, are still being typed.
 */
export type CraftAnswersCheck<Handlers> = {
  [Name in keyof Handlers]: [
    AnswerRefusal<CraftAnswerYields<Handlers[Name]>>,
  ] extends [never]
    ? unknown
    : AnswerRefusal<CraftAnswerYields<Handlers[Name]>>;
};

declare const TABLE_CONTEXT: unique symbol;

/**
 * The constraint of a table. TypeScript shows it in the place of the table while
 * the handlers are being typed, and keeps it for a route without a table: the
 * mark tells that there is nothing to refuse yet. `undefined` is for
 * `ok ? { a } : {}`, whose `a` may be missing: without it, inference would give
 * the constraint back, and the mark would let that table through.
 */
export type CraftTableContext<Handler> = {
  readonly [name: string]: Handler | undefined;
} & { readonly [TABLE_CONTEXT]?: never };

/** The keys that stand for any number of names: an index signature, a pattern. */
type OpenNames<Table> = keyof {
  [Name in keyof Table as {} extends Record<Name, true> ? Name : never]: true;
};

type Exactly<Type> = <Other>() => Other extends Type ? 1 : 2;

/**
 * `never` for one table. Two tables are told apart by identity: one of them may
 * be assignable to the other and still hold something else.
 */
type SeveralTables<Table, All = Table> = Table extends unknown
  ? Exactly<Table> extends Exactly<All>
    ? never
    : true
  : never;

/**
 * Why a table cannot be read: its names are not written, or it is one table or
 * another. Its data, its waits and its services would then escape every check,
 * so it is refused as a whole. `never` for a table that can be read.
 *
 * TypeScript reduces `ok ? table : {}` to `{}` when both are constants: a choice
 * looks like an empty table. Where something is `Asked`, a table without a name
 * is refused too: written on purpose, it would say nothing.
 */
export type CraftTableRefusal<
  Table,
  Choice extends string,
  Asked extends PropertyKey = never,
> = typeof TABLE_CONTEXT extends keyof NonNullable<Table>
  ? never
  : [SeveralTables<Table>] extends [never]
    ? [OpenNames<Table>] extends [never]
      ? [Asked] extends [never]
        ? never
        : [keyof Table] extends [never]
          ? `The types see no name in this table. Remove it if it is empty. If it is one table or another, write a single table, and choose inside it: ${Choice}`
          : never
      : 'The names of this table are not written: nothing in it can be checked. Write the table with each of its names'
    : `This is one table or another: nothing in it can be checked. Write a single table, and choose inside it: ${Choice}`;

declare const REFUSED: unique symbol;

/**
 * What a table must be to pass: nothing more without a refusal. The message is
 * under a symbol: a `string` type, or a `string` key, would be offered by the
 * editor among the names to write.
 */
export type CraftRefusedTable<Refusal> = [Refusal] extends [never]
  ? unknown
  : { readonly [REFUSED]: Refusal };

/** How an answer, or a reaction, chooses in the place of its table. */
export type CraftAnswerChoice = 'go: () => ok ? … : …';

export type CraftNavigationKey<Name extends string> = `navigation:${Name}`;

type CraftNavigationTracking<Data> = {
  derivedPropertiesUsed: { navigation: CraftNavigationHandler<Data> };
  derivedPropertiesExposed: {};
};

/**
 * A navigation is a need, like a service nobody provided yet. It has the shape
 * of a dependency node, so the dependency maps carry it from the link to the
 * route without knowing about navigations.
 */
export interface CraftNavigationNeed<Data>
  extends CraftNavigationTracking<Data> {
  providedIn: 'toProvide';
  dependencies: {};
  browserBoundary: false;
  appStart: false;
}

/** The dependency map of one named link. */
export type CraftNavigationNeedMap<Name extends string, Data> = {
  [Key in CraftNavigationKey<Name>]: CraftNavigationNeed<Data>;
};

/** What `yield* navigate('name', data)` asks for. */
export type CraftNavigationYieldRequest<
  Name extends string,
  Data,
> = ServiceYieldRequest<
  'toProvide',
  Promise<boolean>,
  ServiceTrackingMetadata<
    CraftNavigationKey<Name>,
    'toProvide',
    Promise<boolean>,
    never,
    CraftNavigationTracking<Data>,
    never,
    false,
    false
  >
>;

/** The handler of each navigation in a map of missing providers. */
export type CraftNavigationsOfMissing<Missing> = {
  [Key in keyof Missing as Key extends CraftNavigationKey<infer Name>
    ? Name
    : never]: Missing[Key] extends {
    derivedPropertiesUsed: { navigation: infer Handler };
  }
    ? Handler
    : never;
};

/** The navigations a component contract leaves to what is above it. */
export type CraftNavigationsOfDeps<Deps> = Deps extends {
  missingProvider: infer Missing;
}
  ? CraftNavigationsOfMissing<Missing>
  : {};

/** The navigations a component leaves to what is above it. */
export type CraftNavigationsOf<Component> = CraftNavigationsOfDeps<
  ComponentDepsOf<Component>
>;

/**
 * A service sees the answers, and the new names, above it. One that is still
 * missing below a table is provided above that table: the names it asks for
 * there, with what to do.
 */
export type CraftNavigationsAskedFromAbove<
  Missing,
  Names,
  Advice extends
    string = 'this answer, where it cannot see it. Provide it below, or answer on the route',
> = {
  [Key in keyof Missing as Missing[Key] extends {
    dependencies: infer Needs;
  }
    ? Extract<keyof CraftNavigationsOfMissing<Needs>, Names>
    : never]: `The service "${Key & string}" asks for this navigation and is provided above ${Advice}`;
};

/**
 * The names a table surely answers. A dictionary (`Record<string, …>`) has none
 * for certain, nor has a property that may be missing, or that may be
 * `parentRoute`: those needs go on rising.
 */
export type CraftAnsweredNames<Handlers> = keyof {
  [Name in keyof Handlers as {} extends Pick<Handlers, Name>
    ? never
    : [Extract<Handlers[Name], CraftParentRouteAnswer>] extends [never]
      ? Name
      : never]: true;
};

/** The provider names a table of answers stands for. */
export type CraftAnsweredNavigationKeys<Handlers> = CraftNavigationKey<
  Extract<CraftAnsweredNames<Handlers>, string>
>;

// -----------------------------------------------------------------------------
// Runtime: one table per route or component that answers, chained by injector
// -----------------------------------------------------------------------------

/**
 * What `handleNavigations` holds, whatever the names and the data. A name that
 * may be missing from the table is `undefined` there: it goes on rising.
 */
export type CraftNavigationTable = Readonly<
  Record<
    string,
    CraftNavigationHandler<never> | CraftParentRouteAnswer | undefined
  >
>;

/**
 * A scope that answers nothing: the navigations below it go on rising under
 * another name.
 */
export class ɵCraftNavigationNames<
  const Names extends Readonly<Record<string, string>> = Readonly<
    Record<string, string>
  >,
> {
  readonly names: Names;

  constructor(names: Names) {
    this.names = names;
  }
}

interface CraftNavigationScope {
  /** Read at each answer: a component may render another table. */
  readonly read: () => CraftNavigationTable | ɵCraftNavigationNames;
  /** Where the answers run: they read what the route provides. */
  readonly injector: CraftInjector;
  readonly parent: CraftNavigationScope | null;
}

const CRAFT_NAVIGATION_SCOPE = new CraftToken<CraftNavigationScope>(
  'CraftNavigationScope',
);

/** The provider that makes an injector answer, or rename, the navigations below it. */
export function ɵprovideCraftNavigations(read: CraftNavigationScope['read']) {
  return {
    provide: CRAFT_NAVIGATION_SCOPE,
    useFactory: (): CraftNavigationScope => ({
      read,
      injector: inject(CraftInjector),
      parent: inject(CRAFT_NAVIGATION_SCOPE, {
        optional: true,
        skipSelf: true,
      }),
    }),
  };
}

/** `null` while the answer waits for a value that is still loading. */
function answerNavigation(
  name: string,
  data: unknown,
  injector: CraftInjector,
): CraftNavigationAnswer | null {
  let scope = runInCraftContext(injector, () =>
    inject(CRAFT_NAVIGATION_SCOPE, { optional: true }),
  );
  for (; scope; scope = scope.parent) {
    const table = scope.read();
    if (table instanceof ɵCraftNavigationNames) {
      // One lookup for one scope: exchanging two names does not loop.
      if (Object.hasOwn(table.names, name)) name = table.names[name];
      continue;
    }
    const handler = Object.hasOwn(table, name) ? table[name] : undefined;
    if (typeof handler === 'function') {
      try {
        return executeYieldable(
          handler as (data: unknown) => CraftNavigationAnswer,
          [data],
          scope.injector,
        );
      } catch (error) {
        // It waits for a value that is loading: nowhere to go, for now.
        if (isCraftNotSettled(error)) return null;
        throw error;
      }
    }
  }
  throw new Error(
    `Navigation "${name}" is not answered: no route or component above it lists "${name}" in handleNavigations. Fix: handleNavigations: { ${name}: () => ({ to: '…' }) } on the route. A service only sees the answers above the place that provides it.`,
  );
}

function isHistoryBack(
  answer: CraftNavigationAnswer,
): answer is CraftHistoryBack {
  return 'kind' in answer && answer.kind === 'craft-history-back';
}

function goBack(injector: CraftInjector): boolean {
  return runInCraftContext(
    injector,
    () => ɵinjectCraftHistory()?.back?.() ?? false,
  );
}

/** The name of the directive behind `a('name', …)`. */
export const ɵCRAFT_NAMED_LINK = 'CraftNamedLink';

/**
 * What `a('name', { data })` mounts: the link asks the nearest answer above it
 * for its address, again each time the data or what the answer reads changes.
 */
export function ɵcraftNamedLink(
  name: string,
  data: unknown,
): CraftNodeDirective<Readonly<Record<never, never>>> {
  return craftNodeDirective<Readonly<Record<never, never>>>(
    ɵCRAFT_NAMED_LINK,
    [],
    (context) => {
      let answer: CraftNavigationAnswer | null = null;
      const goesBack = () => answer !== null && isHistoryBack(answer);
      return ɵmountCraftRouterLink(context, {
        read: () => {
          const value =
            typeof data === 'function'
              ? executeYieldable(data as () => unknown, [], context.injector)
              : (data ?? {});
          // Without its data yet, or its answer: a link that leads nowhere.
          answer =
            value === null || value === undefined
              ? null
              : answerNavigation(name, value, context.injector);
          return answer && isHistoryBack(answer) ? answer.fallback : answer;
        },
        goesBack,
        leave: () => goesBack() && goBack(context.injector),
      });
    },
  );
}

/**
 * Asks for a navigation without a link: after a mutation, from a button, from a
 * service. It has the names, the data and the answers of the links.
 *
 * ```ts
 * button({ *click() { yield* navigate('openProduct', { productId }); } }, 'Open')
 * ```
 *
 * Resolves to `true` once the navigation has ended, like
 * `CraftRouter.navigate`, and to `false` when it did not happen, or while the
 * answer waits for a value that is loading. The browser does not say when it has gone back: that
 * answer resolves to `true` at once.
 */
export function navigate<const Name extends string>(
  name: Name,
): Generator<CraftNavigationYieldRequest<Name, {}>, Promise<boolean>, unknown>;
export function navigate<const Name extends string, Data extends object>(
  name: Name,
  data: Data,
): Generator<
  CraftNavigationYieldRequest<Name, Data>,
  Promise<boolean>,
  unknown
>;
export function* navigate(
  name: string,
  data: object = {},
): Generator<unknown, Promise<boolean>, Promise<boolean>> {
  return yield {
    [SERVICE_YIELD_REQUEST_MARKER]: true,
    name: `navigation:${name}`,
    providedIn: 'toProvide',
    resolve: (injector: CraftInjector) =>
      untracked(() => {
        const answer = answerNavigation(name, data, injector);
        if (!answer) return Promise.resolve(false);
        const back = isHistoryBack(answer);
        if (back && goBack(injector)) return Promise.resolve(true);
        const router = runInCraftContext(
          injector,
          () => ɵinjectCraftRouterRuntime() as CraftRouter,
        );
        return router.navigate(back ? answer.fallback : answer);
      }),
  };
}
