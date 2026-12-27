/**
 * Types of exposure: the tokens a factory returns to expose part of a
 * service, what they materialize into, and the properties they derive.
 */

import type {
  CallableShell,
  MergeObjectUnion,
  RootExposureKey,
} from '../craft-service.shared';
import type { BrandServiceReactiveProperties } from '../yieldable';
import type { SERVICE_EXPOSURE_TOKEN_MARKER } from './service-symbols';
import type {
  DerivedPropertiesTracking,
  MaybeErrorOutput,
  ServiceDependencyAccessRequest,
} from './service-types';

export type SelectableOutput<Inputs extends object, Config, Output> =
  MaybeErrorOutput<Inputs, Config, Output> extends infer Result
    ? Result extends object
      ? Result
      : never
    : never;

type PublicExposedOutput<Exposed> = Exposed extends object
  ? BrandServiceReactiveProperties<Omit<Exposed, RootExposureKey>>
  : Exposed;

export type ExposedOutput<Output, Exposed> = Output extends (
  ...args: any[]
) => any
  ? RootExposureKey extends keyof Exposed
    ? CallableShell<Output> & PublicExposedOutput<Exposed>
    : PublicExposedOutput<Exposed>
  : PublicExposedOutput<Exposed>;

export type OutputDependencyKeys<Output extends object> = Extract<
  keyof Output,
  string
>;

type ExposureTokenMetadata<Key extends string = string, Value = unknown> = {
  key: Key;
  value: Value;
};

type DependencyToken<Key extends string, Value> = {
  (): Generator<ServiceDependencyAccessRequest<Key, Value>, Value, unknown>;
  readonly [SERVICE_EXPOSURE_TOKEN_MARKER]: ExposureTokenMetadata<Key, Value>;
};

type PropertyExposureTokens<Output extends object> = {
  [Key in OutputDependencyKeys<Output>]: DependencyToken<Key, Output[Key]>;
};

type CallableExposureRootToken<Output extends (...args: any[]) => any> = {
  /**
   * Root callable token for the exposed service.
   *
   * `yield* $self()` gives access to the original callable service without
   * exposing it publicly.
   *
   * Returning `$self` from the exposure object re-attaches that callable to
   * the root of the final exposed value.
   *
   * Example:
   * `return { $self, incrementCounter: increment }`
   *
   * The final result stays callable via `myRef()`, but never exposes a public
   * `myRef.$self` property.
   */
  $self: DependencyToken<RootExposureKey, Output>;
};

type ExposureTokens<Output extends object> = PropertyExposureTokens<Output> &
  (Output extends (...args: any[]) => any
    ? CallableExposureRootToken<Output>
    : {});

type ExposureTokenKeys<Output extends object> = Extract<
  keyof ExposureTokens<Output>,
  string
>;

type ExposureTokenValue<
  Output extends object,
  Key extends ExposureTokenKeys<Output>,
> =
  Key extends OutputDependencyKeys<Output>
    ? Output[Key]
    : Key extends RootExposureKey
      ? Output
      : never;

type TokenSourceKey<Value> = Value extends {
  readonly [SERVICE_EXPOSURE_TOKEN_MARKER]: ExposureTokenMetadata<
    infer Key,
    any
  >;
}
  ? Key
  : never;

type TokenResolvedValue<Value> = Value extends {
  readonly [SERVICE_EXPOSURE_TOKEN_MARKER]: ExposureTokenMetadata<
    any,
    infer Resolved
  >;
}
  ? Resolved
  : never;

type MaterializeExposureValue<Value> = [TokenResolvedValue<Value>] extends [
  never,
]
  ? Value
  : TokenResolvedValue<Value>;

export type MaterializeExposureResult<Value> = Value extends object
  ? {
      [Key in keyof Value]: MaterializeExposureValue<Value[Key]>;
    }
  : MaterializeExposureValue<Value>;

export type ExposureYield<Output extends object> = {
  [Key in ExposureTokenKeys<Output>]: ServiceDependencyAccessRequest<
    Key,
    ExposureTokenValue<Output, Key>
  >;
}[ExposureTokenKeys<Output>];

type InvalidRootExposureAliases<Exposed extends object> = Extract<
  {
    [Key in keyof Exposed]-?: TokenSourceKey<
      Exposed[Key]
    > extends RootExposureKey
      ? Key extends RootExposureKey
        ? never
        : Key & string
      : never;
  }[keyof Exposed],
  string
>;

export type ValidateRootExposure<Exposed extends object> = [
  InvalidRootExposureAliases<Exposed>,
] extends [never]
  ? Exposed
  : never;

export type ExposureSelector<
  Output extends object,
  Exposed extends object,
  Yielded = never,
> = (
  dependencies: ExposureTokens<Output>,
) =>
  | ValidateRootExposure<Exposed>
  | Generator<Yielded, ValidateRootExposure<Exposed>, unknown>;

type ExposureSourceRecord<Value> = [TokenSourceKey<Value>] extends [never]
  ? never
  : {
      [Key in TokenSourceKey<Value>]: MaterializeExposureValue<Value>;
    };

type ExposureAliasRecord<Key extends PropertyKey, Value> = [
  TokenSourceKey<Value>,
] extends [never]
  ? never
  : Key extends string
    ? { [Property in Key]: MaterializeExposureValue<Value> }
    : never;

type DirectlyUsedProperties<Exposed extends object> = MergeObjectUnion<
  {
    [Key in keyof Exposed]-?: ExposureSourceRecord<Exposed[Key]>;
  }[keyof Exposed]
>;

type DirectlyExposedProperties<Exposed extends object> = MergeObjectUnion<
  {
    [Key in keyof Exposed]-?: ExposureAliasRecord<Key, Exposed[Key]>;
  }[keyof Exposed]
>;

type YieldedUsedProperties<Yielded> = MergeObjectUnion<
  Yielded extends ServiceDependencyAccessRequest<
    infer Key extends string,
    infer Result
  >
    ? { [Property in Key]: Result }
    : never
>;

export type DerivedPropertiesForExposure<
  Exposed extends object,
  Yielded,
> = DerivedPropertiesTracking<
  DirectlyUsedProperties<Exposed> & YieldedUsedProperties<Yielded>,
  DirectlyExposedProperties<Exposed>
>;
