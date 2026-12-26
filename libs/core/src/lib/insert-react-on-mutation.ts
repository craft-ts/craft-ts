import { WritableSignal } from './host/craft-compat';
import type {
  CraftSettledSourcesOf,
  CraftSettledCodesOf,
} from './craft-settled';
import {
  InsertionParams,
  QueryDeclarativeEffect,
  type PublicResourceInsertions,
  type ReloadInsertionRequest,
  type MutationActivityRequest,
  ResourceExceptionConstraints,
} from './query.core';
import { ResourceByIdRef } from './resource-by-id';
import { reactOnMutationEffect } from './util/react-on-mutation-effect';
import type { ResourceAttemptEvents } from './resource-attempt-events';
import { InternalType } from './util/types/util.type';
import type { ReloadQueriesConfig } from './util/types/shared.type';
import {
  rawReactiveFacade,
  type YieldableReactiveSignal,
  type YieldableReactiveValue,
} from './reactive-read';

// A conditional callback can request a reload. Disabled or empty options cannot.
type ReloadTrigger = keyof Exclude<ReloadQueriesConfig<any>, false>;
type MutationReloadRequest<Reload> = Reload extends object
  ? [Exclude<Reload[keyof Reload & ReloadTrigger], false | undefined>] extends [
      never,
    ]
    ? never
    : ReloadInsertionRequest
  : never;

type ReactionWrites =
  | 'update'
  | 'optimisticUpdate'
  | 'patch'
  | 'optimisticPatch';
type ActivityOf<Mutation, Write, Reload> = [
  MutationReloadRequest<Reload> | Exclude<Write, undefined>,
] extends [never]
  ? never
  : Mutation extends { readonly settledValue: infer Reader }
    ? MutationActivityRequest<
        CraftSettledSourcesOf<Reader>,
        CraftSettledCodesOf<Reader>
      >
    : never;

// Whether the dotted `Path` leads somewhere in `State`. Both conditionals
// distribute, so a `null` or optional object on the way is looked into. An
// array takes any path.
type PathInState<State, Path> = State extends readonly unknown[]
  ? true
  : State extends object
    ? Path extends `${infer Head}.${infer Tail}`
      ? Head extends keyof State
        ? PathInState<State[Head], Tail>
        : false
      : Path extends keyof State
        ? true
        : false
    : false;

// `Options` captures the keys of its first level only: the paths written under
// `patch` and `optimisticPatch` are checked against the query state here.
type UnknownPatchKeys<Options, State> = {
  [Write in 'patch' | 'optimisticPatch']?: Options extends Record<
    Write,
    infer Patch
  >
    ? {
        [Path in keyof Patch]: true extends PathInState<State, Path>
          ? unknown
          : never;
      }
    : unknown;
};

/**
 * `crossTab: true` sends the mutation name and nothing else, so it only goes
 * with the one reaction another tab can replay from that: a plain reload on
 * success. The strings below are the compile errors.
 */
type CrossTabContract<Options, Reload, Grouped> =
  'crossTab' extends keyof Options
    ? [Grouped] extends [false]
      ? {
          [Key in Exclude<
            keyof Options,
            'crossTab' | 'reload'
          >]: 'craft-ts: crossTab cannot be combined with this option. The other tab only receives the mutation name: keep crossTab with reload: { onMutationResolved: true } alone, and declare this reaction in a second insertReactOnMutation';
        } & ([Reload] extends [PlainReloadOnSuccess]
          ? [Exclude<keyof Reload, 'onMutationResolved'>] extends [never]
            ? unknown
            : { reload: CrossTabReloadError }
          : { reload: CrossTabReloadError })
      : {
          // An object, not a string: `true & 'text'` would collapse to `never`.
          crossTab: {
            readonly error: 'craft-ts: crossTab is not available when the query or the mutation has an identifier. The other tab only receives the mutation name, not which entry changed';
          };
        }
    : unknown;

type PlainReloadOnSuccess = { readonly onMutationResolved: true };

type CrossTabReloadError =
  'craft-ts: crossTab requires reload: { onMutationResolved: true }, with no function and no other trigger';

type PublicMutation = {
  readonly kind: 'mutation';
  readonly events$: ResourceAttemptEvents<any>;
  readonly resourceParamsSrc: YieldableReactiveValue<any>;
  readonly mutate?: (...args: any[]) => unknown;
  readonly select?: (...args: any[]) => unknown;
};

type PublicMutationState<Mutation> = Mutation extends {
  readonly events$: ResourceAttemptEvents<infer Value>;
}
  ? Value
  : unknown;

type PublicMutationParams<Mutation> = Mutation extends {
  readonly resourceParamsSrc: YieldableReactiveValue<infer Params>;
}
  ? Mutation extends { readonly mutate: (...args: any[]) => unknown }
    ? Params
    : Exclude<Params, undefined>
  : unknown;

type PublicMutationArgs<Mutation> = Mutation extends {
  readonly mutate: (args: infer Args) => unknown;
}
  ? Args
  : PublicMutationParams<Mutation>;

type PublicMutationIdentifier<Mutation> = Mutation extends {
  readonly select: (identifier: infer Identifier) => unknown;
}
  ? Identifier
  : unknown;

/**
 * Creates an insertion function that makes a query react to mutation attempts.
 *
 * This insertion enables declarative synchronization between queries and mutations, allowing you to:
 * - Optimistically update query data when a mutation starts (before server response)
 * - Update query data when a mutation completes successfully
 * - Patch specific fields in query data based on mutation parameters
 * - Reload queries when mutations complete
 * - Filter which query instances should react (when using identifiers)
 *
 * @remarks
 * This is particularly useful for:
 * - **Optimistic UI updates**: Show changes immediately while the mutation is processing
 * - **Cache synchronization**: Keep local query cache in sync with server state after mutations
 * - **Selective updates**: Update only relevant query instances based on identifiers
 * - **Complex state management**: Coordinate multiple queries reacting to the same mutation
 *
 * @param mutation - The mutation to react to. Can be either:
 *   - A standard mutation (ResourceLikeMutationRef)
 *   - A mutation with identifier for grouped instances (ResourceByIdLikeMutationRef)
 * @param mutationEffectOptions - Configuration for how the query should react:
 *   - `optimisticUpdate`: Function to update query state immediately when mutation starts (loading state)
 *   - `update`: Function to update query state when mutation completes (resolved state)
 *   - `optimisticPatch`: Object mapping query fields to mutation values for optimistic updates
 *   - `patch`: Object mapping query fields to mutation values for final updates
 *   - `reload`: Configuration to reload the query when mutation reaches specific states
 *   - `filter`: Function to determine which query instances should react (required when using identifiers)
 *   - `crossTab`: `true` also reloads the same query in the other tabs of the application when the mutation
 *     succeeds here. Requires `reload: { onMutationResolved: true }` and nothing else, so it is not
 *     available with identifiers. The only thing sent is `{ v: 1, mutation: '<name>' }`
 *
 * Success callbacks receive `mutationValue`, and exception reloads receive
 * `mutationError`. All callbacks see the original `mutationParams`, not a
 * subsequent invocation's params. The resource readers remain live.
 *
 * @returns An insertion function that can be passed to query() to enable the reactive behavior
 *
 * @example
 * Basic optimistic update with patch
 * ```ts
 * const updateUserMutation = yield* mutation({
 *   method: (data: { id: string; name: string }) => data,
 *   loader: async ({ params }) => {
 *     const response = await fetch(`/api/users/${params.id}`, {
 *       method: 'PATCH',
 *       body: JSON.stringify(params),
 *     });
 *     return response.json();
 *   },
 * }));
 *
 * const userQuery = yield* query(
 *   {
 *     params: () => ({ userId: currentUserId() }),
 *     loader: async ({ params }) => {
 *       const response = await fetch(`/api/users/${params.userId}`);
 *       return response.json();
 *     },
 *   },
 *   insertReactOnMutation(updateUserMutation, {
 *     // Optimistically update the name while mutation is loading
 *     optimisticPatch: {
 *       name: ({ mutationParams }) => mutationParams.name,
 *     },
 *     // Apply final update when mutation resolves
 *     patch: {
 *       name: ({ mutationParams }) => mutationParams.name,
 *     },
 *   })
 * ));
 *
 * // When mutation is triggered, query updates immediately (optimistic)
 * yield* updateUserMutation.mutate({ id: '123', name: 'New Name' });
 * // userQuery.value().name is now 'New Name' (optimistic)
 *
 * // When mutation completes, patch confirms the change
 * // userQuery.value().name remains 'New Name' (confirmed)
 * ```
 *
 * @example
 * Full state update on mutation completion
 * ```ts
 * const deleteTodoMutation = yield* mutation({
 *   method: (todoId: string) => ({ todoId }),
 *   loader: async ({ params }) => {
 *     await fetch(`/api/todos/${params.todoId}`, { method: 'DELETE' });
 *     return { deleted: true };
 *   },
 * }));
 *
 * const todosQuery = yield* query(
 *   {
 *     params: () => ({}),
 *     loader: async () => {
 *       const response = await fetch('/api/todos');
 *       return response.json(); // Returns Todo[]
 *     },
 *   },
 *   insertReactOnMutation(deleteTodoMutation, {
 *     // Remove the deleted todo from the list optimistically
 *     optimisticUpdate: ({ queryResource, mutationParams }) => {
 *       const currentTodos = queryResource.value() ?? [];
 *       return currentTodos.filter(todo => todo.id !== mutationParams.todoId);
 *     },
 *     // Confirm the deletion when mutation resolves
 *     update: ({ queryResource, mutationParams }) => {
 *       const currentTodos = queryResource.value() ?? [];
 *       return currentTodos.filter(todo => todo.id !== mutationParams.todoId);
 *     },
 *   })
 * ));
 * ```
 *
 * @example
 * Reload query after mutation
 * ```ts
 * const createPostMutation = yield* mutation({
 *   method: (data: { title: string; content: string }) => data,
 *   loader: async ({ params }) => {
 *     const response = await fetch('/api/posts', {
 *       method: 'POST',
 *       body: JSON.stringify(params),
 *     });
 *     return response.json();
 *   },
 * }));
 *
 * const postsQuery = yield* query(
 *   {
 *     params: () => ({ page: 1 }),
 *     loader: async ({ params }) => {
 *       const response = await fetch(`/api/posts?page=${params.page}`);
 *       return response.json();
 *     },
 *   },
 *   insertReactOnMutation(createPostMutation, {
 *     // Reload the posts list when mutation completes
 *     reload: {
 *       onMutationResolved: true, // Reload on success
 *     },
 *   })
 * ));
 *
 * // When mutation completes, postsQuery automatically reloads
 * yield* createPostMutation.mutate({ title: 'New Post', content: 'Content' });
 * ```
 *
 * @example
 * Filtered updates with identifiers
 * ```ts
 * const updatePostMutation = yield* mutation({
 *   method: (data: { postId: string; title: string }) => data,
 *   loader: async ({ params }) => {
 *     const response = await fetch(`/api/posts/${params.postId}`, {
 *       method: 'PATCH',
 *       body: JSON.stringify(params),
 *     });
 *     return response.json();
 *   },
 * }));
 *
 * const postsQuery = yield* query(
 *   {
 *     params: () => currentPostId(),
 *     identifier: (params) => params, // params is the postId
 *     loader: async ({ params }) => {
 *       const response = await fetch(`/api/posts/${params}`);
 *       return response.json();
 *     },
 *   },
 *   insertReactOnMutation(updatePostMutation, {
 *     // Only update the query instance that matches the mutation's postId
 *     filter: ({ queryIdentifier, mutationParams }) =>
 *       queryIdentifier === mutationParams.postId,
 *     patch: {
 *       title: ({ mutationParams }) => mutationParams.title,
 *     },
 *   })
 * ));
 *
 * // Only the query instance for post '123' will be updated
 * yield* updatePostMutation.mutate({ postId: '123', title: 'Updated Title' });
 * console.log(postsQuery.select('123')?.value()?.title); // 'Updated Title'
 * console.log(postsQuery.select('456')?.value()?.title); // unchanged
 * ```
 *
 * @example
 * Complex nested field updates
 * ```ts
 * const updateUserProfileMutation = yield* mutation({
 *   method: (data: { userId: string; profile: { bio: string; avatar: string } }) => data,
 *   loader: async ({ params }) => {
 *     const response = await fetch(`/api/users/${params.userId}/profile`, {
 *       method: 'PATCH',
 *       body: JSON.stringify(params.profile),
 *     });
 *     return response.json();
 *   },
 * }));
 *
 * const userQuery = yield* query(
 *   {
 *     params: () => ({ userId: currentUserId() }),
 *     loader: async ({ params }) => {
 *       const response = await fetch(`/api/users/${params.userId}`);
 *       return response.json(); // Returns { id, name, profile: { bio, avatar, ... } }
 *     },
 *   },
 *   insertReactOnMutation(updateUserProfileMutation, {
 *     optimisticPatch: {
 *       'profile.bio': ({ mutationParams }) => mutationParams.profile.bio,
 *       'profile.avatar': ({ mutationParams }) => mutationParams.profile.avatar,
 *     },
 *   })
 * ));
 *
 * // Nested fields are updated optimistically
 * yield* updateUserProfileMutation.mutate({
 *   userId: '123',
 *   profile: { bio: 'New bio', avatar: 'new-avatar.jpg' }
 * });
 * ```
 */
export function insertReactOnMutation<
  QueryResourceState extends object | undefined,
  QueryResourceParams,
  QueryResourceArgsParams,
  QueryIsMethod extends boolean,
  QuerySourceParams,
  QueryGroupIdentifier,
  QueryInsertions,
  Mutation extends PublicMutation,
  MutationResourceState = PublicMutationState<Mutation>,
  MutationResourceParams = PublicMutationParams<Mutation>,
  MutationResourceArgsParams = PublicMutationArgs<Mutation>,
  MutationIsMethod = Mutation extends {
    readonly mutate: (...args: any[]) => unknown;
  }
    ? true
    : false,
  MutationSourceParams = unknown,
  MutationGroupIdentifier = PublicMutationIdentifier<Mutation>,
  MutationInsertions = unknown,
  MutationExceptions extends
    ResourceExceptionConstraints = ResourceExceptionConstraints,
  QueryExceptions extends
    ResourceExceptionConstraints = ResourceExceptionConstraints,
  const Reload = unknown,
  const Options extends object = {},
>(
  mutation: Mutation,
  mutationEffectOptions: QueryDeclarativeEffect<{
    query: InternalType<
      NoInfer<QueryResourceState>,
      NoInfer<QueryResourceParams>,
      NoInfer<QueryResourceArgsParams>,
      [unknown] extends [NoInfer<QueryGroupIdentifier>] ? false : true,
      NoInfer<QueryIsMethod>,
      NoInfer<QueryInsertions>,
      NoInfer<QueryGroupIdentifier>,
      NoInfer<QuerySourceParams>,
      NoInfer<QueryExceptions>
    >;
    mutation: InternalType<
      NoInfer<MutationResourceState>,
      NoInfer<MutationResourceParams>,
      NoInfer<MutationResourceArgsParams>,
      [unknown] extends [MutationGroupIdentifier] ? false : true,
      NoInfer<MutationIsMethod>,
      NoInfer<MutationInsertions>,
      NoInfer<MutationGroupIdentifier>,
      NoInfer<MutationSourceParams>,
      NoInfer<MutationExceptions>
    >;
  }> & { reload?: Reload; crossTab?: true } & Options &
    Record<
      Exclude<keyof Options, ReactionWrites | 'reload' | 'filter' | 'crossTab'>,
      never
    > &
    NoInfer<UnknownPatchKeys<Options, QueryResourceState>> &
    NoInfer<
      CrossTabContract<
        Options,
        Reload,
        [unknown] extends [QueryGroupIdentifier]
          ? [unknown] extends [MutationGroupIdentifier]
            ? false
            : true
          : true
      >
    >,
) {
  return function* (
    context:
      | InsertionParams<
          QueryResourceState,
          QueryResourceParams,
          QueryExceptions,
          QueryInsertions
        >
      | {
          // ! avoid to use InsertionByIdParams it is broking the typing inference
          resourceById: YieldableReactiveSignal<
            ResourceByIdRef<
              QueryGroupIdentifier & string,
              QueryResourceState,
              QueryResourceParams
            >,
            'resourceById'
          >;
          resourceParamsSrc: YieldableReactiveSignal<
            WritableSignal<QueryResourceParams | undefined>,
            'resourceParamsSrc'
          >;
          identifier: (
            params: NonNullable<QueryResourceParams>,
          ) => QueryGroupIdentifier;
          insertions: keyof PublicResourceInsertions<QueryInsertions> extends string
            ? PublicResourceInsertions<QueryInsertions>
            : never;
        },
  ): Generator<
    | MutationReloadRequest<Reload>
    | ActivityOf<Mutation, Options[keyof Options & ReactionWrites], Reload>,
    void,
    unknown
  > {
    // The subscription belongs to the query's injector; nothing is exposed.
    type RuntimeTargets = Parameters<typeof reactOnMutationEffect>[0];
    reactOnMutationEffect(
      {
        queryTargeted: rawReactiveFacade(
          'resource' in context ? context.resource : context.resourceById,
        ) as unknown as RuntimeTargets['queryTargeted'],
        mutationTargeted: rawReactiveFacade(
          mutation,
        ) as unknown as RuntimeTargets['mutationTargeted'],
      },
      mutationEffectOptions as unknown as Parameters<
        typeof reactOnMutationEffect
      >[1],
    );
  };
}
