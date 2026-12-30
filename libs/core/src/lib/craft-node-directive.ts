import {
  runInCraftContext,
  type EffectRef,
  type CraftInjector,
} from './host/craft-compat';
import { type CraftServiceProvider, ɵcraftValueService } from './craft-service';
import {
  CRAFT_REGISTRATION_TARGET,
  type CraftRegistrationTarget,
} from './craft-register-for-runtime';
import type { CraftGenExceptionMarker } from './craft-gen';
import type { RuntimePromiseAwaitRequest } from './craft-generator-runtime';
import type { CraftDomAdapter } from './host/craft-dom';
import type { RuntimeTemporalAwaitRequest } from './temporal-runtime';

/** Runtime marker shared by core-authored DOM directives and the Craft renderer. */
export const CRAFT_NODE_DIRECTIVE = Symbol.for(
  '@craft-ts/core/craft-node-directive',
);

/**
 * Creates a reactive effect owned by the current node-directive mount. It waits
 * and fails like an attribute of the element: what it reads may still be
 * loading. `clear` then undoes what the last run wrote.
 */
export type CraftNodeEffectFactory = (
  name: string,
  effectFn: () => void,
  clear?: () => void,
) => EffectRef;

const craftNodeEffectFactoryService = ɵcraftValueService(
  { name: 'CraftNodeEffectFactory', providedIn: 'toProvide' },
  (inputs: { $provided: CraftNodeEffectFactory }) => inputs.$provided,
) as unknown as {
  CraftNodeEffectFactory: () => Generator<
    never,
    CraftNodeEffectFactory,
    unknown
  >;
  provideCraftNodeEffectFactory: (
    value: CraftNodeEffectFactory,
  ) => CraftServiceProvider;
  CRAFT_NODE_EFFECT_FACTORY_META_DATA: { inject(): CraftNodeEffectFactory };
};

export const CraftNodeEffectFactory =
  craftNodeEffectFactoryService.CraftNodeEffectFactory;
export const provideCraftNodeEffectFactory = (
  value: CraftNodeEffectFactory,
): CraftServiceProvider =>
  craftNodeEffectFactoryService.provideCraftNodeEffectFactory(value);
export const ɵinjectCraftNodeEffectFactoryIn = (
  injector: CraftInjector,
): CraftNodeEffectFactory =>
  runInCraftContext(injector, () =>
    craftNodeEffectFactoryService.CRAFT_NODE_EFFECT_FACTORY_META_DATA.inject(),
  );

/** The element-scoped services and reactive inputs available to a DOM directive. */
export interface CraftNodeDirectiveContext<
  Props extends Readonly<Record<string, unknown>> = Readonly<
    Record<string, unknown>
  >,
> {
  readonly element: Element;
  readonly injector: CraftInjector;
  readonly renderer: CraftDomAdapter;
  /**
   * The current directive inputs. Reading this property inside an effect tracks
   * input updates without remounting the directive.
   */
  readonly props: Props;
}

export type CraftNodeDirectiveMount<
  Props extends Readonly<Record<string, unknown>> = Readonly<
    Record<string, unknown>
  >,
> = (context: CraftNodeDirectiveContext<Props>) => void | (() => void);

export interface CraftNodeDirectiveDefinition<
  Props extends Readonly<Record<string, unknown>> = Readonly<
    Record<string, unknown>
  >,
> {
  readonly name: string;
  readonly inputs: readonly (keyof Props & string)[];
  readonly mount: CraftNodeDirectiveMount<Props>;
}

export interface CraftNodeDirective<
  Props extends Readonly<Record<string, unknown>> = Readonly<
    Record<string, unknown>
  >,
> extends CraftRegistrationTarget<
    string,
    'directive',
    CraftNodeDirectiveContext<Props>
  > {
  readonly [CRAFT_NODE_DIRECTIVE]: CraftNodeDirectiveDefinition<Props>;
}

export declare const CRAFT_NODE_DIRECTIVE_YIELDS: unique symbol;

/**
 * Type-only carrier for what a directive asks for once it is mounted: the
 * yields of the generator it was given. `.pipe(...)` adds their services to the
 * node, so a missing provider is refused like one read by an attribute. It
 * refuses their exceptions and their waits like those of a `click`: a handler
 * runs at once, and no `catchNode` receives what it raises.
 */
export type CraftNodeDirectiveYieldsCarrier<Yielded = never> = {
  readonly [CRAFT_NODE_DIRECTIVE_YIELDS]?: Yielded;
};

export declare const ɵCRAFT_NODE_DIRECTIVE_READS: unique symbol;

/**
 * Same as {@link CraftNodeDirectiveYieldsCarrier} for what a directive reads
 * while its node is rendered (a field, an address, a condition) and not in a
 * handler: a `catchNode` above answers for these exceptions.
 */
export type ɵCraftNodeDirectiveReadsCarrier<Yielded = never> = {
  readonly [ɵCRAFT_NODE_DIRECTIVE_READS]?: Yielded;
};

/** What only the async driver runs: a handler that yields one throws. */
export type ɵCraftWaitRequest =
  | RuntimePromiseAwaitRequest
  | RuntimeTemporalAwaitRequest;

/**
 * What a callback given to a directive asks for, from the type of its result.
 * Same answer as the callback bound to a DOM event such as `click`: only one
 * that returns its generator is driven with certainty, so only that one asks for
 * its services.
 *
 * Its exceptions and its waits are another matter: a branch that returns a
 * generator beside a branch that does not can still raise or wait, and keeps
 * them.
 *
 * An unknown request answers `never`, or it would absorb the requests of the
 * other callbacks of the same directive.
 */
export type CraftCallbackYields<Result> = [Result] extends [
  Generator<infer Yielded, unknown, never>,
]
  ? unknown extends Yielded
    ? never
    : Yielded
  : CraftBranchFailures<Result>;

/** The exceptions and waits of the generator members of a union of results. */
type CraftBranchFailures<Result> =
  Result extends Generator<infer Yielded, unknown, never>
    ? unknown extends Yielded
      ? never
      : Extract<Yielded, CraftGenExceptionMarker<any> | ɵCraftWaitRequest>
    : never;

/** Creates a functional directive mounted directly on a rendered DOM node. */
export function craftNodeDirective<
  const Props extends Readonly<Record<string, unknown>>,
>(
  name: string,
  inputs: readonly (keyof Props & string)[],
  mount: CraftNodeDirectiveMount<Props>,
): CraftNodeDirective<Props> {
  const directive = (() => undefined) as unknown as CraftNodeDirective<Props>;

  Object.defineProperty(directive, CRAFT_NODE_DIRECTIVE, {
    value: { name, inputs, mount },
    enumerable: false,
  });
  Object.defineProperty(directive, CRAFT_REGISTRATION_TARGET, {
    value: { kind: 'directive', name },
    enumerable: false,
  });

  return directive;
}

export function isCraftNodeDirective(
  value: unknown,
): value is CraftNodeDirective<any> {
  return typeof value === 'function' && CRAFT_NODE_DIRECTIVE in value;
}
