import type {
  AnyCraftException,
  ExtractCraftException,
  ExtractCraftGenExceptions,
  StripCraftException,
} from '@craft-ts/core';
import type { Effect } from 'effect';

// ---------------------------------------------------------------------------
// Task 3.4 — reading a craft program as an Effect signature.
//
// This is a PROJECTION and nothing else: it changes no runtime behaviour and is
// not used by the bridge. Its only job is to make a craft generator's contract
// legible to someone who reads Effect, in docs and in hover tooltips, where
// `Generator<CraftGenExceptionMarker<...> | ..., User, unknown>` is unreadable
// and `Effect<User, UserNotFound>` is not.
// ---------------------------------------------------------------------------

type ProgramYielded<Program> = Program extends (
  ...args: never[]
) => Generator<infer Yielded, unknown, unknown>
  ? Yielded
  : Program extends Generator<infer Yielded, unknown, unknown>
    ? Yielded
    : never;

type ProgramReturn<Program> = Program extends (
  ...args: never[]
) => Generator<unknown, infer Return, unknown>
  ? Return
  : Program extends Generator<unknown, infer Return, unknown>
    ? Return
    : never;

/**
 * The exceptions a craft generator may fail with.
 *
 * A program never yields an exception: it advertises it. A `craftGen`
 * invocation, a settled read or `runEffect` put a `CraftGenExceptionMarker` in
 * the generator's `Yielded`, and that marker is where the union is read from.
 * A generator handed as is to a host (a loader, a guard) has not been through
 * `craftGen` yet, so the exceptions it returns are still in its return type:
 * they count too.
 */
export type CraftProgramExceptions<Program> =
  | Extract<
      ExtractCraftGenExceptions<ProgramYielded<Program>>,
      AnyCraftException
    >
  | ExtractCraftException<ProgramReturn<Program>>;

/** What a craft generator resolves to once its exceptions are set aside. */
export type CraftProgramSuccess<Program> = StripCraftException<
  ProgramReturn<Program>
>;

/**
 * Projects a craft program onto `Effect<A, E>`.
 *
 * @example
 * // hover shows Effect<User, UserNotFoundException>
 * type LoadUser = AsEffect<typeof loadUserProgram>;
 */
export type AsEffect<Program> = Effect.Effect<
  CraftProgramSuccess<Program>,
  CraftProgramExceptions<Program>
>;
