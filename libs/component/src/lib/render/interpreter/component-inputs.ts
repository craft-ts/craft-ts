/**
 * The inputs of a component instance: the slots that hold their values, the
 * input shells that keep a stable identity across input changes, and the proxy
 * traps that expose the inputs by name.
 */

import { ɵCraftInputSlots } from '@craft-ts/core/internal';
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
    (value !== null && typeof value !== 'function' && typeof value !== 'object')
  );
}

/**
 * The callable an input is to its component: calling it reads the current
 * value. Content inputs are object-shaped at the call site but component
 * factories receive callable input shells, so the shell also exposes the
 * object's properties — the factory can use `content.header` without eagerly
 * evaluating a slot.
 */
function createInputShell(inputs: ComponentInputs, index: number): unknown {
  const input = (...callbackArgs: unknown[]) => {
    const current = inputs.readSlot(index);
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
  return new Proxy(input, new InputShellHandler(inputs, index));
}

class InputShellHandler implements ProxyHandler<object> {
  private readonly inputs: ComponentInputs;
  private readonly index: number;

  constructor(inputs: ComponentInputs, index: number) {
    this.inputs = inputs;
    this.index = index;
  }

  private source(): unknown {
    return this.inputs.readSlot(this.index);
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

/**
 * One slot per input, in the order of `keys`, then one for the host properties.
 * Also the handler of the one object a component template receives: its inputs,
 * by name.
 */
export class ComponentInputs
  extends ɵCraftInputSlots
  implements ProxyHandler<object>
{
  readonly keys: readonly string[];
  private readonly lexicalContext: RenderContext;
  private shells: unknown[] | undefined = undefined;

  constructor(
    keys: readonly string[],
    props: Readonly<Record<string, unknown>>,
    hostProps: Readonly<Record<string, unknown>>,
    lexicalContext: RenderContext,
  ) {
    const values = keys.map((key) => props[key]);
    values.push(hostProps);
    super(values);
    this.keys = keys;
    this.lexicalContext = lexicalContext;
  }

  /** The slot of the host properties, after those of the inputs. */
  get hostSlot(): number {
    return this.keys.length;
  }

  /**
   * A shell is created when the template first reads its input: an input the
   * template never reads costs nothing.
   */
  shell(index: number): unknown {
    // The slot past the inputs is not one of them.
    if (index >= this.keys.length) return undefined;
    return ((this.shells ??= [])[index] ??= createInputShell(this, index));
  }

  private read(index: number): unknown {
    const value = this.readSlot(index);
    return shouldUseInputShell(value)
      ? this.shell(index)
      : preserveContentDeclarationContext(value, this.lexicalContext);
  }

  get(target: object, property: string | symbol, receiver: unknown): unknown {
    const index = this.keys.indexOf(String(property));
    return index !== -1
      ? this.read(index)
      : Reflect.get(target, property, receiver);
  }

  has(target: object, property: string | symbol): boolean {
    return (
      this.keys.includes(String(property)) || Reflect.has(target, property)
    );
  }

  ownKeys(target: object): (string | symbol)[] {
    return [...new Set([...Reflect.ownKeys(target), ...this.keys])];
  }

  getOwnPropertyDescriptor(
    target: object,
    property: string | symbol,
  ): PropertyDescriptor | undefined {
    const index = this.keys.indexOf(String(property));
    return index === -1
      ? Reflect.getOwnPropertyDescriptor(target, property)
      : {
          configurable: true,
          enumerable: true,
          value: this.read(index),
        };
  }
}
