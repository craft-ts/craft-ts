import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { architectureReport } from './architecture-graph';
import { analyzeDependencyGraph } from './dependency-graph';
import {
  collectSchemaAxisBindings,
  stateAxisSchemaBindingFindings,
} from './schema-axis-graph';

/**
 * The fixtures type-check against the real `effect`, `@craft-ts/style` and
 * `schema-cases`: the rule reads types, so a stubbed declaration would only
 * prove it agrees with the stub.
 */
const workspace = resolve(import.meta.dirname, '../../../..');
const roots: string[] = [];
afterAll(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

const SCHEMA = `
  import { Schema } from 'effect';
  export const Order = Schema.Struct({
    status: Schema.Literals(['pending', 'paid']),
    payment: Schema.Literals(['pending', 'paid']),
    title: Schema.String,
    lines: Schema.Array(Schema.Struct({ kind: Schema.optional(Schema.Literals(['gift', 'sale'])) })),
  });
`;
const SHEET = `
  import { defineStateAxis } from '@craft-ts/style';
  export const statusTone = defineStateAxis('status', ['pending', 'paid']);
`;
const VIEW = `
  import type { Order } from './order';
  export const attributes = (order: typeof Order.Type) => ({
    'data-status': order.status,
  });
`;
const spec = ({
  imports = `import { Order } from './order';`,
  schema = 'Order',
  bind = '{ status: statusTone }',
  use = 'contentCases(visualMatrix([]), toContentCases(cases));',
  block = 'it',
} = {}) => `
  import { contentCases, visualMatrix } from '@craft-ts/style-testing';
  import { schemaCases, toContentCases } from '@craft-ts/style-testing/schema-cases';
  import { Schema } from 'effect';
  import { statusTone } from './order.style';
  ${imports}
  declare const it: { (name: string, run: () => void): void; skip(name: string, run: () => void): void };
  ${block}('renders every order', () => {
    const { cases } = schemaCases(${schema}, { bind: ${bind} });
    ${use}
  });
`;

async function analyse(
  overrides: Record<string, string | undefined> = {},
  collect = true,
) {
  const rootDir = await mkdtemp(join(tmpdir(), 'craft-schema-axis-'));
  roots.push(rootDir);
  await symlink(join(workspace, 'node_modules'), join(rootDir, 'node_modules'));
  const files: Record<string, string | undefined> = {
    'tsconfig.json': JSON.stringify({
      extends: join(workspace, 'tsconfig.base.json'),
      compilerOptions: { strict: true, types: [], rootDir: '/' },
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
    }),
    'src/order.ts': SCHEMA,
    'src/order.style.ts': SHEET,
    'src/view.ts': VIEW,
    'src/order.spec.ts': spec(),
    ...overrides,
  };
  for (const [name, text] of Object.entries(files)) {
    if (text === undefined) continue;
    await mkdir(dirname(join(rootDir, name)), { recursive: true });
    await writeFile(join(rootDir, name), text);
  }
  const graph = analyzeDependencyGraph({
    rootDir,
    collectors: collect ? [collectSchemaAxisBindings] : [],
  });
  return { graph, findings: stateAxisSchemaBindingFindings(graph) };
}

const messages = async (overrides: Record<string, string | undefined>) =>
  (await analyse(overrides)).findings.map(({ message }) => message);

const axisNode = (graph: ReturnType<typeof analyzeDependencyGraph>) =>
  graph.nodes.find((node) => node.kind === 'state-axis');

describe('a linked axis passes', () => {
  it('records the field and the spec that bind it', async () => {
    const { graph, findings } = await analyse();

    expect(findings).toEqual([]);
    expect(axisNode(graph)?.details).toEqual({
      attribute: 'data-status',
      points: ['paid', 'pending'],
      boundBy: [
        { path: 'status', spec: 'src/order.spec.ts:9', unstyledLiterals: [] },
      ],
      rejected: [],
    });
  });

  it('accepts the Standard Schema the application hands to a primitive', async () => {
    expect(
      await messages({
        'src/api.ts': `
          import { Schema } from 'effect';
          import { Order } from './order';
          export const orderInput = Schema.toStandardSchemaV1(Order);
        `,
        'src/order.spec.ts': spec({
          imports: `import { orderInput } from './api';`,
          schema: 'orderInput',
        }),
      }),
    ).toEqual([]);
  });

  it('accepts a schema kept only as a typed Standard Schema', async () => {
    expect(
      await messages({
        'src/api.ts': `
          import { Schema } from 'effect';
          import type { StandardSchemaV1 } from '@craft-ts/core';
          import { Order } from './order';
          export const orderInput: StandardSchemaV1<unknown, typeof Order.Type> =
            Schema.toStandardSchemaV1(Order);
        `,
        'src/order.spec.ts': spec({
          imports: `import { orderInput } from './api';`,
          schema: 'orderInput',
        }),
      }),
    ).toEqual([]);
    // Type-checks `effect` and `@craft-ts/core` from cold: seconds alone, far
    // more beside the other projects of a CI run.
  }, 120_000);

  it('binds a one-point flag axis to a boolean, and says what is unstyled', async () => {
    const { graph, findings } = await analyse({
      'src/order.ts': SCHEMA.replace(
        'title: Schema.String',
        'urgent: Schema.Boolean',
      ),
      'src/order.style.ts': `
        import { defineStateAxis } from '@craft-ts/style';
        export const statusTone = defineStateAxis('status', ['true']);
      `,
      'src/order.spec.ts': spec({ bind: '{ urgent: statusTone }' }),
    });

    expect(findings).toEqual([]);
    expect(axisNode(graph)?.details?.['boundBy']).toEqual([
      expect.objectContaining({ unstyledLiterals: ['false'] }),
    ]);
  });

  it('accepts a schema typed as possibly absent, like a contract output', async () => {
    expect(
      await messages({
        'src/api.ts': `
          import { Schema } from 'effect';
          import { Order } from './order';
          export const contract: { output?: typeof Order } = {
            output: Schema.toStandardSchemaV1(Order),
          };
        `,
        'src/order.spec.ts': spec({
          imports: `import { contract } from './api';`,
          schema: 'contract.output!',
        }),
      }),
    ).toEqual([]);
    expect(
      await messages({
        'src/api.ts': `
          import { Order } from './order';
          export const contract: { output?: typeof Order } = { output: Order };
        `,
        'src/order.spec.ts': spec({
          imports: `import { contract } from './api';`,
          schema: 'contract.output',
        }),
      }),
    ).toEqual([]);
  });

  it('follows a local name given to the application schema', async () => {
    expect(
      await messages({
        'src/order.spec.ts': spec({
          imports: `
            import { Order } from './order';
            const input = Order;
          `,
          schema: 'input',
        }),
      }),
    ).toEqual([]);
  });

  it('walks into array items and optional fields', async () => {
    expect(
      await messages({
        'src/order.style.ts': `
          import { defineStateAxis } from '@craft-ts/style';
          export const statusTone = defineStateAxis('status', ['gift', 'sale']);
        `,
        'src/order.spec.ts': spec({ bind: `{ 'lines[].kind': statusTone }` }),
      }),
    ).toEqual([]);
  });
});

describe('a broken link fails', () => {
  const only = async (overrides: Record<string, string | undefined>) => {
    const found = await messages(overrides);
    expect(found).toHaveLength(1);
    return found[0];
  };

  it('no spec binds the axis', async () => {
    expect(await only({ 'src/order.spec.ts': spec({ bind: '{}' }) })).toContain(
      'No schemaCases(schema, { bind })',
    );
  });

  it('the project has no spec at all', async () => {
    expect(await only({ 'src/order.spec.ts': undefined })).toContain(
      'No schemaCases(schema, { bind })',
    );
  });

  it('the field was renamed in the schema', async () => {
    expect(
      await only({
        'src/order.ts': SCHEMA.replace('status:', 'state:'),
        'src/view.ts': VIEW.replace('order.status', 'order.state'),
      }),
    ).toContain(`'status' is not in the schema`);
  });

  it('a literal was renamed, so a point is unreachable', async () => {
    expect(
      await only({
        'src/order.ts': SCHEMA.replace(
          `status: Schema.Literals(['pending', 'paid'])`,
          `status: Schema.Literals(['pending', 'settled'])`,
        ),
      }),
    ).toContain(`no literal of 'status' reaches the point(s) paid`);
  });

  it('the axis gained a point no literal reaches', async () => {
    expect(
      await only({
        'src/order.style.ts': SHEET.replace(`'paid']`, `'paid', 'refunded']`),
      }),
    ).toContain('refunded');
  });

  it('the field stopped being a closed set', async () => {
    expect(
      await only({
        'src/order.ts': SCHEMA.replace(
          `status: Schema.Literals(['pending', 'paid'])`,
          'status: Schema.String',
        ),
      }),
    ).toContain('is not a closed set of literals');
  });

  it('the spec redeclares the schema instead of importing it', async () => {
    expect(
      await only({
        'src/order.spec.ts': spec({
          imports: `const Copy = Schema.Struct({ status: Schema.Literals(['pending', 'paid']) });`,
          schema: 'Copy',
        }),
      }),
    ).toContain('the application does not declare');
  });

  it('the spec redeclares the fields behind the application type', async () => {
    expect(
      await only({
        'src/order.spec.ts': spec({
          imports: `
            import { Order } from './order';
            const Copy = Schema.Struct({ ...Order.fields, status: Schema.Literals(['pending', 'paid']) });
          `,
          schema: 'Copy',
        }),
      }),
    ).toContain('the application does not declare');
  });

  it('the spec redeclares the schema under the application type', async () => {
    expect(
      await only({
        'src/order.spec.ts': spec({
          imports: `
            import { Order } from './order';
            const Copy: Schema.Schema<typeof Order.Type> = Schema.Struct({
              status: Schema.Literals(['pending', 'paid']),
              payment: Schema.Literals(['pending', 'paid']),
              title: Schema.String,
              lines: Schema.Array(Schema.Struct({ kind: Schema.optional(Schema.Literals(['gift', 'sale'])) })),
            });
          `,
          schema: 'Copy',
        }),
      }),
    ).toContain('the application does not declare');
  });

  it('a local name hides a redeclared schema', async () => {
    expect(
      await only({
        'src/order.spec.ts': spec({
          imports: `
            import { Order } from './order';
            const Copy: Schema.Schema<typeof Order.Type> = Schema.Struct({
              status: Schema.Literals(['pending', 'paid']),
              payment: Schema.Literals(['pending', 'paid']),
              title: Schema.String,
              lines: Schema.Array(Schema.Struct({ kind: Schema.optional(Schema.Literals(['gift', 'sale'])) })),
            });
            const input = Copy;
          `,
          schema: 'input',
        }),
      }),
    ).toContain('the application does not declare');
  });

  it('the spec feeds its own fields to an application helper', async () => {
    expect(
      await only({
        'src/envelope.ts': `
          import { Schema } from 'effect';
          export const envelope = <Fields extends Schema.Struct.Fields>(fields: Fields) =>
            Schema.Struct(fields);
        `,
        'src/order.spec.ts': spec({
          imports: `import { envelope } from './envelope';`,
          schema: `envelope({ status: Schema.Literals(['pending', 'paid']) })`,
        }),
      }),
    ).toContain('the application does not declare');
  });

  it('the test is skipped', async () => {
    expect(
      await only({ 'src/order.spec.ts': spec({ block: 'it.skip' }) }),
    ).toContain('the test is skipped');
  });

  it('the cases are derived and then dropped', async () => {
    expect(await only({ 'src/order.spec.ts': spec({ use: '' }) })).toContain(
      'never reach contentCases',
    );
  });

  it('the cases are filtered before the matrix', async () => {
    expect(
      await only({
        'src/order.spec.ts': spec({
          use: 'contentCases(visualMatrix([]), toContentCases(cases.filter(() => false)));',
        }),
      }),
    ).toContain('never reach contentCases');
  });

  it('every template writes a constant into the attribute', async () => {
    expect(
      await only({
        'src/view.ts': `export const attributes = { 'data-status': 'paid' };`,
      }),
    ).toContain('no template sets data-status from a value');
  });
});

describe('what the rule does not establish', () => {
  it('cannot tell two fields with the same literals apart', async () => {
    // `view.ts` writes `status`; the spec binds `payment`. Pinned so that the
    // limit is a known one, not a discovery.
    expect(
      await messages({
        'src/order.spec.ts': spec({ bind: '{ payment: statusTone }' }),
      }),
    ).toEqual([]);
  });
});

describe('in the architecture report', () => {
  const unbound = { 'src/order.spec.ts': spec({ bind: '{}' }) };

  it('is off until the application turns it on', async () => {
    const { graph } = await analyse(unbound);
    const rules = (options?: Parameters<typeof architectureReport>[1]) =>
      architectureReport(graph, options).violations.map(({ rule }) => rule);

    expect(rules()).not.toContain('state-axis-schema-bound');
    expect(
      rules({ severity: { 'state-axis-schema-bound': 'error' } }),
    ).toContain('state-axis-schema-bound');
  });

  it('is waived one axis at a time', async () => {
    const { graph, findings } = await analyse(unbound);
    const report = architectureReport(graph, {
      severity: { 'state-axis-schema-bound': 'error' },
      waivers: [
        {
          rule: 'state-axis-schema-bound',
          target: 'axis:src/order.style.ts#statusTone',
          reason: 'interface state',
        },
      ],
    });

    expect(findings.map(({ target }) => target)).toEqual([
      'axis:src/order.style.ts#statusTone',
    ]);
    expect(report.waived).toHaveLength(1);
    expect(report.violations.map(({ rule }) => rule)).not.toContain(
      'state-axis-schema-bound',
    );
  });

  it('fails when the graph was built without the collector', async () => {
    const { findings } = await analyse({}, false);

    expect(findings).toEqual([
      expect.objectContaining({
        target: '*',
        message: expect.stringContaining('collectSchemaAxisBindings'),
      }),
    ]);
  });
});
