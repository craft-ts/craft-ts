/**
 * The inputs object a component template receives: input shells that keep a
 * stable identity across input changes, and the proxy that exposes the inputs
 * by name.
 */

import type { ɵCraftPrivateCell } from '@craft-ts/core/internal';
import {
  isGeneratorFunction,
  isGenerator,
  YIELDABLE_METHOD,
  isYieldableValue,
  yieldableInvocation,
} from '@craft-ts/core';
import { CONTENT_DECLARATION_CONTEXT } from '../../types';
import type { RenderContext } from './render-context';

function preserveContentDeclarationContext(
  value: unknown,
  context: unknown,
): unknown {
  if (typeof value !== 'function') return value;
  if (
    (value as Partial<Record<typeof CONTENT_DECLARATION_CONTEXT, unknown>>)[
      CONTENT_DECLARATION_CONTEXT
    ] !== undefined
  ) {
    return value;
  }
  const wrapped = (...args: unknown[]) =>
    (value as (...innerArgs: unknown[]) => unknown)(...args);
  Object.defineProperty(wrapped, CONTENT_DECLARATION_CONTEXT, {
    value: context,
    enumerable: false,
    configurable: false,
    writable: false,
  });
  return wrapped;
}

function shouldUseInputShell(value: unknown): boolean {
  return (
    (typeof value === 'function' &&
      (isGeneratorFunction(value) || isYieldableValue(value))) ||
    // `undefined` is handed back as is: wrapped, an absent input would look
    // given to the component it is forwarded to.
    (value !== undefined &&
      value !== null &&
      typeof value !== 'function' &&
      typeof value !== 'object')
  );
}

/**
 * The callable an input is to its component: calling it reads the current
 * value. Content inputs are object-shaped at the call site but component
 * factories receive callable input shells, so the shell also exposes the
 * object's properties — the factory can use `content.header` without eagerly
 * evaluating a slot.
 */
export function createInputShell(source: ɵCraftPrivateCell<unknown>): unknown {
  const input = (...callbackArgs: unknown[]) => {
    const current = source();
    if (callbackArgs.length > 0 && typeof current === 'function') {
      return (current as (...args: unknown[]) => unknown)(...callbackArgs);
    }
    const value =
      typeof current === 'function' ? (current as () => unknown)() : current;

    return isGenerator(value)
      ? value
      : yieldableInvocation<unknown, unknown>(value);
  };
  // The handler answers for the yieldable-method mark, which is only ever
  // looked up with `in`: no property to define on each shell.
  return new Proxy(input, new InputShellHandler(source));
}

class InputShellHandler implements ProxyHandler<object> {
  private readonly source: ɵCraftPrivateCell<unknown>;

  constructor(source: ɵCraftPrivateCell<unknown>) {
    this.source = source;
  }

  get(target: object, property: string | symbol, receiver: unknown): unknown {
    const current = this.source();
    if (
      typeof current === 'object' &&
      current !== null &&
      property in current
    ) {
      return Reflect.get(current, property);
    }
    if (property === YIELDABLE_METHOD) return true;
    return Reflect.get(target, property, receiver);
  }

  has(target: object, property: string | symbol): boolean {
    const current = this.source();
    return (
      (typeof current === 'object' &&
        current !== null &&
        property in current) ||
      property === YIELDABLE_METHOD ||
      property in target
    );
  }

  ownKeys(target: object): (string | symbol)[] {
    const current = this.source();
    return [
      ...new Set([
        ...Reflect.ownKeys(target),
        ...(typeof current === 'object' && current !== null
          ? Reflect.ownKeys(current)
          : []),
      ]),
    ];
  }

  getOwnPropertyDescriptor(
    target: object,
    property: string | symbol,
  ): PropertyDescriptor | undefined {
    const current = this.source();
    if (
      typeof current === 'object' &&
      current !== null &&
      property in current
    ) {
      return {
        configurable: true,
        enumerable: true,
        value: Reflect.get(current, property),
      };
    }
    return Reflect.getOwnPropertyDescriptor(target, property);
  }
}

/** The one object a component template receives: its inputs, by name. */
export class ComponentInputsHandler implements ProxyHandler<object> {
  private readonly propKeys: readonly string[];
  private readonly propSources: readonly ɵCraftPrivateCell<unknown>[];
  private readonly inputShell: (index: number) => unknown;
  private readonly lexicalContext: RenderContext;
  /** Names asked for while the instance had no such input. */
  private missed: Set<string> | undefined;
  private enumerated = false;

  constructor(
    propKeys: readonly string[],
    propSources: readonly ɵCraftPrivateCell<unknown>[],
    inputShell: (index: number) => unknown,
    lexicalContext: RenderContext,
  ) {
    this.propKeys = propKeys;
    this.propSources = propSources;
    this.inputShell = inputShell;
    this.lexicalContext = lexicalContext;
  }

  private read(index: number): unknown {
    const value = this.propSources[index]();
    return shouldUseInputShell(value)
      ? this.inputShell(index)
      : preserveContentDeclarationContext(value, this.lexicalContext);
  }

  /**
   * Did the instance look for `name` and find nothing? It may have drawn or
   * built something from that absence, so the input cannot be added to it.
   */
  lookedFor(name: string): boolean {
    return this.enumerated || this.missed?.has(name) === true;
  }

  private miss(property: string | symbol): void {
    if (typeof property === 'string') (this.missed ??= new Set()).add(property);
  }

  get(target: object, property: string | symbol, receiver: unknown): unknown {
    const index = this.propKeys.indexOf(String(property));
    if (index !== -1) return this.read(index);
    this.miss(property);
    return Reflect.get(target, property, receiver);
  }

  has(target: object, property: string | symbol): boolean {
    if (this.propKeys.includes(String(property))) return true;
    this.miss(property);
    return Reflect.has(target, property);
  }

  ownKeys(target: object): (string | symbol)[] {
    this.enumerated = true;
    return [...new Set([...Reflect.ownKeys(target), ...this.propKeys])];
  }

  getOwnPropertyDescriptor(
    target: object,
    property: string | symbol,
  ): PropertyDescriptor | undefined {
    const index = this.propKeys.indexOf(String(property));
    if (index === -1) this.miss(property);
    return index === -1
      ? Reflect.getOwnPropertyDescriptor(target, property)
      : {
          configurable: true,
          enumerable: true,
          value: this.read(index),
        };
  }
}
