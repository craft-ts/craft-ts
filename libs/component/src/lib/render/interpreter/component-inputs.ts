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
  isCraftDevMode,
} from '@craft-ts/core';
import { CONTENT_DECLARATION_CONTEXT } from '../../types';
import type { RenderContext } from './render-context';
import { resolveTemplateValue } from './template-bindings';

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
    // A service member read in the template, such as a translated text.
    isGenerator(value) ||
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
export function createInputShell(
  source: ɵCraftPrivateCell<unknown>,
  lexicalContext: RenderContext,
): unknown {
  const input = (...callbackArgs: unknown[]) => {
    const current = source();
    // Driven where the call was written; the generator is resolved once.
    if (isGenerator(current)) {
      return yieldableInvocation<unknown, unknown>(
        resolveTemplateValue(current, lexicalContext),
      );
    }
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

const reportedUnread = new Set<string>();

/**
 * Says once per component and name that a call-site prop goes nowhere. A name
 * mentioned in the source of a reader, the template or a service it hands its
 * inputs to, is not reported: an input read later, in an event handler, has
 * not been read when the component finishes rendering.
 */
export function reportUnreadInputs(
  component: string,
  keys: readonly string[],
  readers: readonly ((...args: never[]) => unknown)[],
): void {
  for (const key of keys) {
    const id = `${component}\n${key}`;
    if (reportedUnread.has(id)) continue;
    reportedUnread.add(id);
    if (
      readers.some((reader) =>
        mentions(Function.prototype.toString.call(reader), key),
      )
    )
      continue;
    console.warn(
      `[craft component] "${key}" passed to ${component} was not read while it rendered. It is not a host property, so it is not applied to any element. Read it as an input, or set an element attribute with attrs: { '${key}': … }.`,
    );
  }
}

/**
 * May `source` read `name`? As a member (`inputs.name`) or as a word of its
 * own; `name: …` only writes a property, such as an element attribute.
 */
function mentions(source: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `\\.\\s*${escaped}(?![\\w$-])|(?<![\\w$-])${escaped}(?![\\w$-]|['"]?\\s*:)`,
  ).test(source);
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
  /** Inputs the instance asked for; kept only to report the others. */
  private readonly used: Set<string> | undefined = isCraftDevMode()
    ? new Set()
    : undefined;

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

  /**
   * Inputs given a value that the instance has not asked for: a misspelt name
   * or an element attribute passed to a component. Empty outside development.
   */
  unreadKeys(): readonly string[] {
    const used = this.used;
    if (used === undefined || this.enumerated) return [];
    return this.propKeys.filter(
      (key, index) =>
        // `key` identifies the call in a list: it is not meant to be read.
        key !== 'key' &&
        !used.has(key) &&
        this.propSources[index]() !== undefined,
    );
  }

  private miss(property: string | symbol): void {
    if (typeof property === 'string') (this.missed ??= new Set()).add(property);
  }

  get(target: object, property: string | symbol, receiver: unknown): unknown {
    const index = this.propKeys.indexOf(String(property));
    if (index !== -1) {
      this.used?.add(String(property));
      return this.read(index);
    }
    this.miss(property);
    return Reflect.get(target, property, receiver);
  }

  has(target: object, property: string | symbol): boolean {
    if (this.propKeys.includes(String(property))) {
      this.used?.add(String(property));
      return true;
    }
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
    else this.used?.add(String(property));
    return index === -1
      ? Reflect.getOwnPropertyDescriptor(target, property)
      : {
          configurable: true,
          enumerable: true,
          value: this.read(index),
        };
  }
}
