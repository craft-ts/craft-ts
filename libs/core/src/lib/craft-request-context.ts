import {
  craftHandshakeName,
  type CraftHandshakeName,
  type CraftHandshakeSchema,
} from './craft-handshake';
import type { CraftSchema, SchemaOutput } from './schema-validation';

export const CRAFT_REQUEST_CONTEXT = Symbol('craft-request-context');

/** A named accessor into the validated, per-invocation client context object. */
export type CraftRequestContext<
  Name extends string,
  Schema extends CraftSchema,
> = {
  readonly [CRAFT_REQUEST_CONTEXT]: true;
  readonly handshake: Name;
  readonly schema: Schema;
  readonly key: Name;
  readonly __value?: SchemaOutput<Schema>;
};

const contextsByHandshake = new Map<
  string,
  CraftRequestContext<string, CraftSchema>
>();

export function craftRequestContext<
  Name extends string,
  Schema extends CraftSchema,
>(
  handshake: CraftHandshakeSchema<Name, Schema>,
): CraftRequestContext<Name, Schema>;
export function craftRequestContext<
  Name extends string,
  Schema extends CraftSchema,
>(
  handshake: CraftHandshakeName<Name>,
  schema: Schema,
): CraftRequestContext<Name, Schema>;
export function craftRequestContext(
  handshake:
    | CraftHandshakeName<string>
    | CraftHandshakeSchema<string, CraftSchema>,
  schema?: CraftSchema,
): CraftRequestContext<string, CraftSchema> {
  const name = craftHandshakeName(handshake);
  if (!name)
    throw new Error('craftRequestContext expects a named craftHandshake.');
  const shape = schema ?? (handshake as CraftSchema);
  if (!shape['~standard'])
    throw new Error(`Request context "${name}" requires a schema.`);
  const value = Object.freeze({
    [CRAFT_REQUEST_CONTEXT]: true as const,
    handshake: name,
    schema: shape,
    key: name,
  });
  contextsByHandshake.set(name, value);
  return value;
}

export function isCraftRequestContext(
  value: unknown,
): value is CraftRequestContext<string, CraftSchema> {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { [CRAFT_REQUEST_CONTEXT]?: unknown })[CRAFT_REQUEST_CONTEXT] ===
      true
  );
}

export function requestContextForHandshake(
  value: unknown,
): CraftRequestContext<string, CraftSchema> | undefined {
  const name = craftHandshakeName(value);
  return name ? contextsByHandshake.get(name) : undefined;
}

export function readCraftRequestContext<
  Context,
  Name extends string,
  Schema extends CraftSchema,
>(
  context: Context,
  requestContext: CraftRequestContext<Name, Schema>,
): SchemaOutput<Schema> {
  if (typeof context !== 'object' || context === null) {
    throw new Error(
      `Request context "${requestContext.handshake}" was not provided for this invocation.`,
    );
  }
  const record = context as Record<string, unknown>;
  if (!(requestContext.key in record)) {
    throw new Error(
      `Request context "${requestContext.handshake}" was not provided for this invocation.`,
    );
  }
  return record[requestContext.key] as SchemaOutput<Schema>;
}
