/** A reproducible command source for model-based state-machine tests. */
export type CraftMachineCommandGenerator<Command> = (
  random: CraftMachineRandom,
) => Command;

/** Small deterministic PRNG; identical seeds produce identical command streams. */
export class CraftMachineRandom {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0 || 0x6d2b79f5;
  }
  next(): number {
    let value = this.state;
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    this.state = value >>> 0;
    return this.state / 0x1_0000_0000;
  }
  integer(maxExclusive: number): number {
    if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1) {
      throw new RangeError('maxExclusive must be a positive safe integer');
    }
    return Math.floor(this.next() * maxExclusive);
  }
}

type InvariantResult = void | boolean;
type SyncInvariant<State, Command> = (
  state: State,
  command: Command,
  index: number,
) => InvariantResult;

export type CraftMachineCheckOptions<State, Command> = Readonly<{
  seed: number;
  runs?: number;
  steps?: number;
  initial: () => State;
  generate: CraftMachineCommandGenerator<Command>;
  transition: (state: State, command: Command) => State | void;
  invariant: SyncInvariant<State, Command>;
  /** Customize which failures a minimized sequence must continue to reproduce. */
  failureSignature?: (error: unknown) => unknown;
}>;

class CraftMachineCheckPhaseError extends Error {
  readonly phase: 'transition' | 'invariant';
  readonly original: unknown;

  constructor(phase: 'transition' | 'invariant', original: unknown) {
    super(original instanceof Error ? original.message : String(original), {
      cause: original,
    });
    this.phase = phase;
    this.original = original;
    this.name = original instanceof Error ? original.name : 'Error';
  }
}

export type CraftMachineCheckFailure<Command> = Readonly<{
  seed: number;
  run: number;
  replay: readonly Command[];
  error: unknown;
}>;

/** Run deterministic command sequences and check invariants after every transition. */
export function checkCraftMachine<State, Command>(
  options: CraftMachineCheckOptions<State, Command>,
): void {
  const runs = options.runs ?? 100;
  const steps = options.steps ?? 50;
  if (
    !Number.isSafeInteger(runs) ||
    runs < 1 ||
    !Number.isSafeInteger(steps) ||
    steps < 1
  ) {
    throw new RangeError('runs and steps must be positive safe integers');
  }
  for (let run = 0; run < runs; run++) {
    const random = new CraftMachineRandom((options.seed + run) >>> 0);
    const commands = Array.from({ length: steps }, () =>
      options.generate(random),
    );
    try {
      replayCraftMachine(options, commands);
    } catch (error) {
      const replay = minimizeFailure(options, commands, error);
      throw new CraftMachineCheckError({
        seed: options.seed,
        run,
        replay,
        error,
      });
    }
  }
}

export class CraftMachineCheckError<Command = unknown> extends Error {
  readonly failure: CraftMachineCheckFailure<Command>;
  constructor(failure: CraftMachineCheckFailure<Command>) {
    super(
      `craft machine check failed (seed ${failure.seed}, run ${failure.run}); minimized replay: ${JSON.stringify(failure.replay)}`,
      { cause: failure.error },
    );
    this.name = 'CraftMachineCheckError';
    this.failure = failure;
  }
}

/** Execute a concrete command sequence, checking the invariant after each step. */
export function replayCraftMachine<State, Command>(
  options: Pick<
    CraftMachineCheckOptions<State, Command>,
    'initial' | 'transition' | 'invariant'
  >,
  commands: readonly Command[],
): State {
  let state = options.initial();
  commands.forEach((command, index) => {
    let next: State | void;
    try {
      next = options.transition(state, command);
    } catch (error) {
      throw new CraftMachineCheckPhaseError('transition', error);
    }
    if (next !== undefined) state = next;
    let result: InvariantResult;
    try {
      result = options.invariant(state, command, index);
    } catch (error) {
      throw new CraftMachineCheckPhaseError('invariant', error);
    }
    if (result === false) {
      throw new CraftMachineCheckPhaseError(
        'invariant',
        new Error('invariant returned false'),
      );
    }
    if (isThenable(result)) {
      throw new CraftMachineCheckPhaseError(
        'invariant',
        new TypeError('invariants must be synchronous'),
      );
    }
  });
  return state;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === 'object' && value !== null && 'then' in value;
}

function defaultFailureSignature(error: unknown): string {
  if (error instanceof CraftMachineCheckPhaseError) {
    return `${error.phase}:${defaultFailureSignature(error.original)}`;
  }
  if (error instanceof Error) return `${error.name}:${error.message}`;
  return `${typeof error}:${String(error)}`;
}

function fails<State, Command>(
  options: CraftMachineCheckOptions<State, Command>,
  commands: readonly Command[],
  signature: unknown,
): boolean {
  try {
    replayCraftMachine(options, commands);
    return false;
  } catch (error) {
    const actual =
      options.failureSignature?.(error) ?? defaultFailureSignature(error);
    return Object.is(actual, signature);
  }
}

function minimizeFailure<State, Command>(
  options: CraftMachineCheckOptions<State, Command>,
  original: readonly Command[],
  originalError: unknown,
): readonly Command[] {
  const signature =
    options.failureSignature?.(originalError) ??
    defaultFailureSignature(originalError);
  let current = [...original];
  let chunk = Math.max(1, Math.floor(current.length / 2));
  while (chunk > 0) {
    let reduced = false;
    for (let start = 0; start < current.length; start += chunk) {
      const candidate = current.filter(
        (_, index) => index < start || index >= start + chunk,
      );
      if (candidate.length && fails(options, candidate, signature)) {
        current = candidate;
        reduced = true;
        break;
      }
    }
    if (!reduced) chunk = Math.floor(chunk / 2);
  }
  return current;
}
