import { ObjectDeepPath } from './object-deep-path-mapper.type';
import {
  AccessTypeObjectPropertyByDottedPath,
  DottedPathPathToTuple,
} from './access-type-object-property-by-dotted-path.type';
import { InternalType, MergeObjects } from './util.type';
import { ResourceByIdRef } from '../../resource-by-id';
import {
  MutationResourceByIdRefHelper,
  ResourceExceptionConstraints,
} from '../../query.core';
import { CraftResourceRef } from '../craft-resource-ref';

// todo rename, and rename server state constraints
export type QueryAndMutationRecordConstraints = {
  query: InternalType<
    unknown,
    unknown,
    unknown,
    unknown,
    boolean,
    unknown,
    unknown,
    unknown,
    ResourceExceptionConstraints
  >;
  mutation: InternalType<
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    ResourceExceptionConstraints
  >;
};

export type ResolvedMutationPayload<
  Record extends QueryAndMutationRecordConstraints,
> = {
  readonly mutationValue: NoInfer<Record['mutation']['state']>;
};

export type CustomReloadOnSpecificMutationStatus<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
  Payload extends object = {},
> = (
  data: MergeObjects<
    [
      {
        queryResource: CraftResourceRef<
          QueryAndMutationRecord['query']['state'],
          QueryAndMutationRecord['query']['params']
        >;
        mutationResource: CraftResourceRef<
          QueryAndMutationRecord['mutation']['state'],
          QueryAndMutationRecord['mutation']['params']
        >;
        mutationParams: QueryAndMutationRecord['mutation']['params'];
      },
      QueryAndMutationRecord['query']['isGroupedResource'] extends true
        ? {
            queryIdentifier: QueryAndMutationRecord['query']['groupIdentifier'];
            queryResources: ResourceByIdRef<
              string,
              QueryAndMutationRecord['query']['state'],
              QueryAndMutationRecord['query']['params']
            >;
          }
        : {},
      QueryAndMutationRecord['mutation']['isGroupedResource'] extends true
        ? {
            mutationIdentifier: QueryAndMutationRecord['mutation']['groupIdentifier'];
            mutationResources: ResourceByIdRef<
              string,
              QueryAndMutationRecord['mutation']['state'],
              QueryAndMutationRecord['mutation']['params']
            >;
          }
        : {},
    ]
  > &
    Payload,
) => boolean;

export type ReloadQueriesConfig<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
> =
  | false
  | {
      onMutationException?:
        | boolean
        | CustomReloadOnSpecificMutationStatus<
            QueryAndMutationRecord,
            { readonly mutationError: unknown }
          >;
      onMutationResolved?:
        | boolean
        | CustomReloadOnSpecificMutationStatus<
            QueryAndMutationRecord,
            ResolvedMutationPayload<QueryAndMutationRecord>
          >;
      onMutationLoading?:
        | boolean
        | CustomReloadOnSpecificMutationStatus<QueryAndMutationRecord>;
    };

export type PatchMutationQuery<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
  Payload extends object = {},
> = QueryAndMutationRecord['query']['state'] extends object
  ? {
      [queryPatchPath in ObjectDeepPath<
        QueryAndMutationRecord['query']['state']
      >]?: AccessTypeObjectPropertyByDottedPath<
        QueryAndMutationRecord['query']['state'],
        DottedPathPathToTuple<queryPatchPath>
      > extends infer TargetedType
        ? PatchQueryFn<QueryAndMutationRecord, TargetedType, Payload>
        : never;
    }
  : never;

export type PatchQueryFn<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
  TargetedType,
  Payload extends object = {},
> = (
  data: MergeObjects<
    [
      {
        queryResource: NoInfer<
          CraftResourceRef<
            QueryAndMutationRecord['query']['state'],
            QueryAndMutationRecord['query']['params']
          >
        >;
        mutationResource: NoInfer<
          CraftResourceRef<
            QueryAndMutationRecord['mutation']['state'],
            QueryAndMutationRecord['mutation']['params']
          >
        >;
        mutationParams: NoInfer<QueryAndMutationRecord['mutation']['params']>;
        targetedState: TargetedType | undefined;
      },
      QueryAndMutationRecord['query']['groupIdentifier'] extends string
        ? {
            queryIdentifier: QueryAndMutationRecord['query']['groupIdentifier'];
            queryResources: ResourceByIdRef<
              QueryAndMutationRecord['query']['groupIdentifier'],
              QueryAndMutationRecord['query']['state'],
              QueryAndMutationRecord['query']['params']
            >;
          }
        : {},
      QueryAndMutationRecord['mutation']['groupIdentifier'] extends string
        ? {
            mutationIdentifier: QueryAndMutationRecord['mutation']['groupIdentifier'];
            mutationResources: MutationResourceByIdRefHelper<QueryAndMutationRecord>;
          }
        : {},
    ]
  > &
    Payload,
) => TargetedType;

export type FilterQueryById<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
> = (
  data: MergeObjects<
    [
      {
        queryResource: CraftResourceRef<
          QueryAndMutationRecord['query']['state'],
          QueryAndMutationRecord['query']['params']
        >;
        mutationResource: CraftResourceRef<
          NoInfer<QueryAndMutationRecord['mutation']['state']>,
          NoInfer<QueryAndMutationRecord['mutation']['params']>
        >;
        mutationParams: NoInfer<QueryAndMutationRecord['mutation']['params']>;
      },
      QueryAndMutationRecord['query']['groupIdentifier'] extends string
        ? {
            queryIdentifier: QueryAndMutationRecord['query']['groupIdentifier'];
            queryResources: ResourceByIdRef<
              QueryAndMutationRecord['query']['groupIdentifier'],
              QueryAndMutationRecord['query']['state'],
              QueryAndMutationRecord['query']['params']
            >;
          }
        : {},
      QueryAndMutationRecord['mutation']['groupIdentifier'] extends string
        ? {
            mutationIdentifier: QueryAndMutationRecord['mutation']['groupIdentifier'];
            mutationResources: ResourceByIdRef<
              QueryAndMutationRecord['mutation']['groupIdentifier'],
              QueryAndMutationRecord['mutation']['state'],
              QueryAndMutationRecord['mutation']['params']
            >;
          }
        : {},
    ]
  >,
) => boolean;

export type ResourceMethod<ParamsArgs, ResourceParams> = (
  args: ParamsArgs,
) => ResourceParams;
