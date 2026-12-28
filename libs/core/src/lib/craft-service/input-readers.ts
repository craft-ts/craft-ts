import { isCraftDevMode } from '../host/craft-compat';

type InputReader = (...args: never[]) => unknown;

const INPUT_READERS = new WeakMap<object, Set<InputReader>>();

const isObject = (value: unknown): value is object => Object(value) === value;

/**
 * Development only: remembers that `reader`, a service factory, was handed
 * `inputs` whole. It may read a member long after the component that owns them
 * has rendered, in an event handler for instance.
 */
export function recordInputReader(inputs: unknown, reader: InputReader): void {
  // The inputs of a component are callable: an object is not always `'object'`.
  if (!isCraftDevMode() || !isObject(inputs)) return;
  const readers = INPUT_READERS.get(inputs) ?? new Set<InputReader>();
  INPUT_READERS.set(inputs, readers.add(reader));
}

/** The service factories that were handed `inputs`. Empty in production. */
export function inputReadersOf(inputs: object): readonly InputReader[] {
  return [...(INPUT_READERS.get(inputs) ?? [])];
}
