/**
 * Shared by the overloads `query`, `mutation` and `asyncProcess` declare for a
 * loader written as a generator.
 *
 * The exceptions of those overloads are spelled out in each signature instead
 * of going through an alias here: an alias would keep its arguments in the
 * printed type of the resource, the loader's `Yielded` among them, and the
 * lint rules that read that text (`no-effect-in-params`) would see the Effect
 * a loader yields on every read of the resource.
 */

/**
 * Keeps a generator loader out of the schema overloads written for a loader
 * that returns its state: a generator is an object, so it would be inferred as
 * the state itself, and what it yields — services, exceptions — would be lost
 * without an error. Those loaders have their own overloads.
 */
export type RejectGeneratorLoaderState<State> = 0 extends 1 & State
  ? unknown
  : [State] extends [Generator<unknown, unknown, never>]
    ? {
        readonly 'craft-ts: this loader returns a generator, which is not a state': never;
      }
    : unknown;

/**
 * A loader of `query`, `mutation` or `asyncProcess`: a function that returns
 * its state, a promise of it, or a generator that resolves to either.
 *
 * It accepts what `GeneratorCompatibleFactory<(param) => Promise<State> |
 * State, Yielded>` accepts. That type writes the generator's result as
 * `Result | Awaited<Result>`, and inferring `State` through `Awaited` keeps
 * one member of a union only: a generator loader returning `User |
 * craftException` was inferred as returning `User`, and then refused for
 * returning the exception. Here `State` is inferred whole.
 */
export type GeneratorCompatibleLoader<Param, State, Yielded = never> = (
  param: Param,
) =>
  | Promise<State>
  | State
  | Generator<Yielded, Promise<State> | State, unknown>;
