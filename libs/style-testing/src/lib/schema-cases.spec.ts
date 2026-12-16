// @vitest-environment node
import { Schema } from 'effect';
import { defineStateAxis } from '@craft-ts/style';
import type { LayoutSignature } from './digest.ts';
import { contentCases, visualMatrix } from './matrix.ts';
import {
  sampleCases,
  schemaCases,
  thresholdCases,
  toContentCases,
} from './schema-cases.ts';

const Line = Schema.Struct({
  label: Schema.String.check(Schema.isMaxLength(40)),
  state: Schema.Literals(['open', 'done']),
});

const Order = Schema.Struct({
  status: Schema.Literals(['draft', 'pending', 'paid']),
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  amount: Schema.Int.check(
    Schema.isBetween({ minimum: 0, maximum: 1_000_000 }),
  ),
  note: Schema.optionalKey(Schema.String),
  coupon: Schema.NullOr(Schema.String),
  lines: Schema.Array(Line).check(Schema.isMaxLength(5)),
});

const signature = (lines: number): LayoutSignature => ({
  columns: {},
  lines: { title: lines },
  wrapped: [],
  clipped: [],
  scrollbars: [],
  overlaps: [],
});

const decodes = <T>(schema: Schema.Schema<T>, values: readonly unknown[]) => {
  const decode = Schema.decodeUnknownSync(schema as unknown as Schema.Codec<T>);
  values.forEach((value) => expect(() => decode(value)).not.toThrow());
};

describe('schemaCases', () => {
  it('is deterministic for a seed, and moves with it', () => {
    const values = (seed: number) =>
      schemaCases(Order, { seed }).cases.map(({ value }) => value);
    expect(values(7)).toEqual(values(7));
    expect(values(7)).not.toEqual(values(8));
  });

  it('keeps the other fields stable when a field is added', () => {
    const narrow = Schema.Struct({ title: Schema.String });
    const wide = Schema.Struct({ title: Schema.String, other: Schema.String });
    const title = (schema: Schema.Schema<{ readonly title: string }>) =>
      schemaCases(schema as Schema.Schema<{ readonly title: string }>, {
        continuous: { title: { max: 10 } },
      }).domains['title']?.valueAt(10).title;
    expect(title(wide)).toBe(title(narrow));
  });

  it('enumerates literals, optional, nullable and array shapes', () => {
    const { cases, skipped } = schemaCases(Order);
    expect(cases.map(({ id }) => id)).toEqual([
      'status=draft',
      'status=pending',
      'status=paid',
      'note=absent',
      'note=present',
      'coupon=null',
      'coupon=present',
      'lines=empty',
      'lines=one',
      'lines=many',
      'lines[].state=open',
      'lines[].state=done',
    ]);
    expect(skipped).toEqual([]);

    const byId = toContentCases(cases);
    expect(byId['status=paid']?.status).toBe('paid');
    expect(byId['note=absent']).not.toHaveProperty('note');
    expect(byId['note=present']).toHaveProperty('note');
    expect(byId['coupon=null']?.coupon).toBeNull();
    expect(byId['lines=empty']?.lines).toHaveLength(0);
    expect(byId['lines=many']?.lines).toHaveLength(3);
    expect(byId['lines[].state=done']?.lines[0]?.state).toBe('done');
  });

  it('enumerates one case per member of a union of structs', () => {
    const Shape = Schema.Union([
      Schema.Struct({
        kind: Schema.Literal('circle'),
        label: Schema.optionalKey(Schema.String),
      }),
      Schema.Struct({ kind: Schema.Literal('square'), round: Schema.Boolean }),
    ]);
    const { cases } = schemaCases(Shape);
    expect(cases.map(({ id }) => id)).toEqual([
      'kind=circle',
      'kind=circle/label=absent',
      'kind=circle/label=present',
      'kind=square',
      'kind=square/round=true',
      'kind=square/round=false',
    ]);
    decodes(
      Shape,
      cases.map(({ value }) => value),
    );
  });

  it('only produces values the schema decodes', () => {
    const { cases, domains } = schemaCases(Order, {
      continuous: ['title', 'amount', 'lines[].label'],
    });
    decodes(
      Order,
      cases.map(({ value }) => value),
    );
    decodes(
      Order,
      Object.values(domains).flatMap((domain) => [
        domain.valueAt(domain.min),
        domain.valueAt(domain.max),
      ]),
    );
  });

  it('reports overrides a cross-field check refuses', () => {
    const Basket = Schema.Struct({
      items: Schema.Array(Schema.String),
    }).check(Schema.makeFilter((basket) => basket.items.length > 0));
    const { cases, skipped } = schemaCases(Basket);
    decodes(
      Basket,
      cases.map(({ value }) => value),
    );
    expect(skipped.map(({ id }) => id)).toContain('items=empty');
  });

  it('reports axis points and branch sides no data reaches', () => {
    const status = defineStateAxis('status', ['pending', 'paid', 'archived']);
    const { coverage } = schemaCases(
      Schema.Struct({
        status: Schema.Literals(['draft', 'pending', 'paid']),
        tags: Schema.Array(Schema.String),
        locked: Schema.Literal(true),
      }),
      { bind: { status, tags: 'has-tags', locked: 'lock' } },
    );
    expect(coverage.gaps).toEqual([
      { path: 'status', axis: 'status', point: 'archived' },
    ]);
    expect(coverage.unboundLiterals).toEqual([
      { path: 'status', axis: 'status', literal: 'draft' },
    ]);
    expect(coverage.branchGaps).toEqual([
      { path: 'locked', branch: 'lock', side: false },
    ]);
  });

  it('refuses a bound path the schema does not have', () => {
    expect(() => schemaCases(Order, { bind: { statu: 'x' } })).toThrow(
      /'statu' is not in the schema/,
    );
  });

  it('reads continuous domains from the schema checks', () => {
    const { domains } = schemaCases(Order, {
      continuous: ['title', 'amount', 'lines[].label'],
    });
    expect(domains['title']).toMatchObject({ unit: 'len', min: 1, max: 80 });
    expect(domains['amount']).toMatchObject({
      unit: 'value',
      min: 0,
      max: 1_000_000,
    });
    expect(domains['lines[].label']).toMatchObject({ min: 0, max: 40 });
    expect(domains['title']?.fieldAt(34)).toHaveLength(34);
    expect(String(domains['title']?.fieldAt(80))).toContain(' ');
  });

  it('writes unbroken text on demand, and needs a bound', () => {
    const Free = Schema.Struct({ title: Schema.String });
    expect(() => schemaCases(Free, { continuous: ['title'] })).toThrow(
      /no finite domain/,
    );
    const { domains } = schemaCases(Free, {
      continuous: { title: { max: 60, text: 'chars' } },
    });
    expect(domains['title']?.fieldAt(60)).toMatch(/^[a-z]{60}$/);
  });

  it('turns layout thresholds into data cases', async () => {
    const domain = schemaCases(Order, { continuous: ['title'] }).domains[
      'title'
    ];
    if (!domain) throw new Error('no domain');
    const { cases, search } = await thresholdCases(domain, (value) =>
      signature(value.title.length < 34 ? 1 : 2),
    );
    expect(cases.map(({ id }) => id)).toEqual(['title@len=33', 'title@len=34']);
    expect(cases[1]?.value.title).toHaveLength(34);
    expect(search.samples).toBeLessThan(20);
  });

  it('samples the same valid values for the same seed', () => {
    const first = sampleCases(Order, { samples: 25, seed: 3 });
    expect(first).toEqual(sampleCases(Order, { samples: 25, seed: 3 }));
    expect(first).not.toEqual(sampleCases(Order, { samples: 25, seed: 4 }));
    expect(first).toHaveLength(25);
    decodes(
      Order,
      first.map(({ value }) => value),
    );
  });

  it('plugs into contentCases', () => {
    const { cases } = schemaCases(Order);
    const scenarios = contentCases(visualMatrix([]), toContentCases(cases));
    expect(scenarios).toHaveLength(cases.length + 1);
    expect(scenarios.map(({ id }) => id)).toContain('base#status=pending');
  });
});
