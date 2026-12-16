// @vitest-environment node
/**
 * `schemaCases` reads the structure of the schema the application declares.
 * That rests on one fact about `effect`: `Schema.toStandardSchemaV1` returns
 * the object it was given. These tests go through the CraftTS APIs that store
 * a schema, and fail if either stops keeping it.
 */
import { craftHandshake, type CraftSchema } from '@craft-ts/core';
import {
  clientContext,
  craftRequestContext,
  serverFunction,
} from '@craft-ts/core/server';
import { Schema, SchemaAST } from 'effect';
import { expectTypeOf } from 'vitest';
import { sampleCases, schemaCases } from './schema-cases.ts';

const shape = () =>
  Schema.Struct({
    status: Schema.Literals(['pending', 'paid']),
    note: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(8))),
    lines: Schema.Array(Schema.String).check(Schema.isMaxLength(3)),
  });

const Order = shape();
type Order = typeof Order.Type;
const orderAst = Order.ast;
const OrderStandard = Schema.toStandardSchemaV1(Order);

/** Same declaration, never converted: what the derivation should still give. */
const expected = schemaCases(shape()).cases;

const derivesTheSame = (cases: readonly unknown[]) =>
  expect(cases).toEqual(expected);

describe('the Standard Schema effect returns', () => {
  it('is the schema itself, structure included', () => {
    expect(OrderStandard).toBe(Order);
    expect(OrderStandard.ast).toBe(orderAst);
    expect(SchemaAST.isObjects(OrderStandard.ast)).toBe(true);
    expect(expected.map(({ id }) => id)).toEqual([
      'status=pending',
      'status=paid',
      'note=absent',
      'note=present',
      'lines=empty',
      'lines=one',
      'lines=many',
    ]);
  });

  it('derives the same cases, all accepted by the validator', () => {
    const { cases } = schemaCases(OrderStandard);

    derivesTheSame(cases);
    expectTypeOf(cases[0]!.value).toEqualTypeOf<Order>();
    for (const { value } of cases) {
      expect(OrderStandard['~standard'].validate(value)).toEqual({ value });
    }
  });
});

describe('a schema read back from a CraftTS declaration', () => {
  it('is still typed and derivable from a server function contract', () => {
    const { contract } = serverFunction('orders.save', OrderStandard, {
      exposure: 'client',
      output: OrderStandard,
    })
      .handler(() => undefined as never)
      .exposeErrors({} as never);

    expect(contract.input).toBe(Order);
    expect(contract.output).toBe(Order);
    const { cases } = schemaCases(contract.input);
    derivesTheSame(cases);
    expectTypeOf(cases[0]!.value).toEqualTypeOf<Order>();
    // `output` is optional on a contract, and typed so.
    derivesTheSame(schemaCases(contract.output!).cases);
  });

  it('is still typed and derivable from a client context', () => {
    const { schema } = clientContext(OrderStandard);

    expect(schema).toBe(Order);
    const { cases } = schemaCases(schema);
    derivesTheSame(cases);
    expectTypeOf(cases[0]!.value).toEqualTypeOf<Order>();
  });

  it('is still typed and derivable from a request context', () => {
    const context = craftRequestContext(
      craftHandshake('schema-cases.order', OrderStandard),
    );

    expect(context.schema).toBe(Order);
    const { cases } = schemaCases(context.schema);
    derivesTheSame(cases);
    expectTypeOf(cases[0]!.value).toEqualTypeOf<Order>();
  });

  it('is derivable once widened to CraftSchema, though no longer typed', () => {
    const widened: CraftSchema = OrderStandard;

    derivesTheSame(schemaCases(widened).cases);
    expect(sampleCases(widened, { samples: 3 })).toHaveLength(3);
  });
});

describe('a Standard Schema from another library', () => {
  const foreign: CraftSchema = {
    '~standard': {
      version: 1,
      vendor: 'zod',
      validate: (value: unknown) => ({ value }),
    },
  };

  it('is refused rather than half-derived', () => {
    expect(() => schemaCases(foreign)).toThrow(/comes from 'zod'/);
    expect(() => sampleCases(foreign)).toThrow(/comes from 'zod'/);
  });
});
