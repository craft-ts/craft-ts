import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);

// The two rules share one predicate: prefer-computed-local-dependency may only
// ask to move a dependency into a computed when no-craft-computed-side-effects
// would accept it there. These fixtures run both rules together on the real
// `@craft-ts/core` and `@craft-ts/i18n` types — a fixture under the OS tmpdir
// would type every import as `any` and prove nothing.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const tempDirectories: string[] = [];

afterAll(async () => {
  await Promise.all(
    tempDirectories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

const SIDE_EFFECTS = 'craft-ts/no-craft-computed-side-effects';
const LOCAL_DEPENDENCY = 'craft-ts/prefer-computed-local-dependency';

describe('computed read safety (prefer-computed-local-dependency + no-craft-computed-side-effects)', () => {
  describe('issue #44 — a service resolved for one computed', () => {
    it('accepts an abstract service resolved in the service body and read by the computed', async () => {
      const messages = await lintFixture(`
        import { abstract, craftComputed, craftService, state } from '@craft-ts/core';

        export const { HostLocale, provideHostLocale } = craftService(
          { name: 'HostLocale', providedIn: 'abstract' },
          abstract<string>(),
        );

        export const { Greeting, provideGreeting } = craftService(
          { name: 'Greeting', providedIn: 'toProvide' },
          function* () {
            const name = yield* state('name', 'Ada');
            const locale = yield* HostLocale();
            yield* craftComputed('greeting', function* () {
              return \`\${locale}: \${yield* name()}\`;
            });
          },
        );
      `);

      expect(messages).toEqual([]);
    });

    it('rejects resolving the abstract service inside the computed and names the missing proof', async () => {
      const messages = await lintFixture(`
        import { abstract, craftComputed, craftService, state } from '@craft-ts/core';

        export const { HostLocale2, provideHostLocale2 } = craftService(
          { name: 'HostLocale2', providedIn: 'abstract' },
          abstract<string>(),
        );

        export const { Greeting2, provideGreeting2 } = craftService(
          { name: 'Greeting2', providedIn: 'toProvide' },
          function* () {
            const name = yield* state('name', 'Ada');
            yield* craftComputed('greeting', function* () {
              const locale = yield* HostLocale2();
              return \`\${locale}: \${yield* name()}\`;
            });
          },
        );
      `);

      expect(messages).toEqual([
        {
          ruleId: SIDE_EFFECTS,
          message: expect.stringContaining(
            '`HostLocale2()` resolves a service',
          ),
        },
      ]);
      expect(messages[0].message).toContain('craftEffect');
      expect(messages[0].message).toContain(
        'Resolve it in the enclosing service body',
      );
    });

    it('keeps a concrete service whose dependencies include a craftEffect out of the computed', async () => {
      const messages = await lintFixture(`
        import { craftComputed, craftEffect, craftPrivate, craftService, state } from '@craft-ts/core';

        export const { Clock, provideClock } = craftService(
          { name: 'Clock', providedIn: 'toProvide' },
          function* () {
            const now = yield* state('now', 0);
            yield* craftPrivate(craftEffect('tick', () => { void now; }));
          },
        );

        export const { Dashboard, provideDashboard } = craftService(
          { name: 'Dashboard', providedIn: 'toProvide' },
          function* () {
            const clock = yield* Clock();
            yield* craftComputed('label', function* () {
              return \`\${yield* clock.now()}\`;
            });
            yield* craftComputed('resolvedInside', function* () {
              const inside = yield* Clock();
              return yield* inside.now();
            });
          },
        );
      `);

      expect(messages).toEqual([
        {
          ruleId: SIDE_EFFECTS,
          message: expect.stringContaining('`Clock()` resolves a service'),
        },
      ]);
    });

    it('still asks to move a core synchronous capability into its computed', async () => {
      const messages = await lintFixture(`
        import { CraftRouter, craftComputed, craftService } from '@craft-ts/core';

        export const { Links, provideLinks } = craftService(
          { name: 'Links', providedIn: 'toProvide' },
          function* () {
            const router = yield* CraftRouter();
            yield* craftComputed('home', function* () {
              return router.serializeUrl(router.createUrlTree(['/']));
            });
          },
        );
      `);

      expect(messages).toEqual([
        {
          ruleId: LOCAL_DEPENDENCY,
          message: expect.stringContaining('Yield it in a generator callback'),
        },
      ]);
    });
  });

  describe('issue #46 — a bound i18n translator read in a computed', () => {
    const I18N_PRELUDE = `
      import { craftComputed, craftExpose, craftService, state } from '@craft-ts/core';
      import { createI18nRuntime, defineLocale, integer, msg, plural } from '@craft-ts/i18n';

      const count = integer('count');
      const en = defineLocale('en', {
        items: plural(count, { one: msg\`\${count} item\`, other: msg\`\${count} items\` }),
      });
    `;

    it('accepts a translator bound to a reactive Craft read', async () => {
      const messages = await lintFixture(`
        ${I18N_PRELUDE}
        export const { Cart } = craftService({ name: 'Cart', providedIn: 'global' }, function* () {
          const runtime = createI18nRuntime({ locales: [en] });
          const language = yield* state('language', 'en');
          const t = runtime.bind(language);
          const lines = yield* state('lines', [1, 2, 3]);
          yield* craftComputed('summary', function* () {
            return yield* t('items', { count: (yield* lines()).length })();
          });
          yield* craftExpose('t', t);
        });
      `);

      expect(messages).toEqual([]);
    });

    it('rejects a translator bound to a generator that is not a reactive read', async () => {
      const messages = await lintFixture(`
        ${I18N_PRELUDE}
        import { craftSleep } from '@craft-ts/core';

        export const { SlowCart } = craftService({ name: 'SlowCart', providedIn: 'global' }, function* () {
          const runtime = createI18nRuntime({ locales: [en] });
          const t = runtime.bind(function* () {
            yield* craftSleep(10);
          });
          const lines = yield* state('lines', [1, 2, 3]);
          yield* craftComputed('summary', function* () {
            return yield* t('items', { count: (yield* lines()).length })();
          });
        });
      `);

      expect(messages).toEqual([
        {
          ruleId: SIDE_EFFECTS,
          message: expect.stringContaining(
            'is bound to a dependency that is not a reactive Craft read',
          ),
        },
      ]);
    });

    const reading = (parameters: string, before = '') => `
      ${I18N_PRELUDE}
      export const { Cart } = craftService({ name: 'Cart', providedIn: 'global' }, function* () {
        const runtime = createI18nRuntime({ locales: [en] });
        const language = yield* state('language', 'en');
        const t = runtime.bind(language);
        const total = yield* state('total', 3, function* ({ set }) {
          yield* craftExpose('bump', () => set(4));
        });
        const doubled = yield* craftComputed('doubled', function* () {
          return (yield* total()) * 2;
        });
        ${before}
        yield* craftComputed('summary', function* () {
          return yield* t('items', ${parameters})();
        });
        yield* craftExpose('t', t);
      });
    `;

    it.each([
      ['a state', reading('{ count: total }')],
      ['a computed', reading('{ count: doubled }')],
      [
        'an inline generator that only reads',
        reading('{ count: function* () { return yield* total(); } }'),
      ],
      [
        'a local generator that only reads',
        reading(
          '{ count: count2 }',
          'const count2 = function* () { return yield* total(); };',
        ),
      ],
      [
        'parameters held in a constant',
        reading('params', 'const params = { count: total };'),
      ],
    ])('accepts a reader parameter that is %s', async (_name, source) => {
      expect(await lintFixture(source)).toEqual([]);
    });

    it.each([
      [
        'a generator of this file that writes',
        reading(
          '{ count: bumped }',
          `const bumped = function* () {
            yield* total.bump();
            return yield* total();
          };`,
        ),
      ],
      ['a generator imported from elsewhere', reading('{ count: imported }')],
      [
        'held in a constant beside a writer',
        reading(
          'params',
          `const params = {
            count: function* () {
              yield* total.bump();
              return 1;
            },
          };`,
        ),
      ],
    ])('refuses a reader parameter: %s', async (name, source) => {
      const imports = name.includes('imported');
      const messages = await lintFixture(
        imports ? `import { imported } from './imported';\n${source}` : source,
        imports
          ? {
              'imported.ts':
                'export function* imported(): Generator<never, number, unknown> { return 1; }\n',
            }
          : {},
      );

      expect(messages).toContainEqual({
        ruleId: SIDE_EFFECTS,
        message: expect.stringContaining(
          'is a reader that is not proven to be a pure read',
        ),
      });
    });

    it('judges the parameters of a translation built outside the computed', async () => {
      const messages = await lintFixture(`
        ${I18N_PRELUDE}
        export const { Cart } = craftService({ name: 'Cart', providedIn: 'global' }, function* () {
          const runtime = createI18nRuntime({ locales: [en] });
          const language = yield* state('language', 'en');
          const t = runtime.bind(language);
          const total = yield* state('total', 3, function* ({ set }) {
            yield* craftExpose('bump', () => set(4));
          });
          const bumped = function* () {
            yield* total.bump();
            return 1;
          };
          const writing = t('items', { count: bumped });
          yield* craftComputed('summary', function* () {
            return yield* writing();
          });
        });
      `);

      expect(messages).toEqual([
        {
          ruleId: SIDE_EFFECTS,
          message: expect.stringContaining('parameter `count`'),
        },
      ]);
    });

    it('accepts reader parameters in a template, with no warning', async () => {
      const rules = [
        'no-craft-computed-side-effects',
        'prefer-computed-local-dependency',
        'require-reactive-template-bindings',
        'require-yieldable-template-method',
        'no-i18n-composition',
      ];
      const messages = await lintFixture(
        `
        ${I18N_PRELUDE}
        import { craftComponent, div, p } from '@craft-ts/component';

        const runtime = createI18nRuntime({ locales: [en] });
        const t = runtime.bind(function* () {});
        export const { Cart } = craftService({ name: 'Cart', providedIn: 'global' }, function* () {
          yield* state('count', 1);
        });
        export const Page = craftComponent('Page', function* () {
          const local = yield* state('local', 2);
          return div([
            p(t('items', { count: Cart.count })),
            p(t('items', { count: local })),
            p(t('items', { count: function* () { return yield* Cart.count(); } })),
          ]);
        });
      `,
        {},
        rules,
      );

      expect(messages).toEqual([]);
    });

    it('rejects a message whose DI-aware token resolves a service inside the computed', async () => {
      const messages = await lintFixture(`
        import { abstract, craftComputed, craftService, state } from '@craft-ts/core';
        import { createI18nRuntime, defineLocale, money, msg } from '@craft-ts/i18n';

        export const { ClientCurrency, provideClientCurrency } = craftService(
          { name: 'ClientCurrency', providedIn: 'abstract' },
          abstract<{ readonly code: string }>(),
        );

        const amount = money('amount', function* () {
          const currency = yield* ClientCurrency();
          return { currency: currency.code };
        });
        const en = defineLocale('en', { total: msg\`Total \${amount}\` });

        export const { Order } = craftService({ name: 'Order', providedIn: 'global' }, function* () {
          const runtime = createI18nRuntime({ locales: [en] });
          const language = yield* state('language', 'en');
          const t = runtime.bind(language);
          const total = yield* state('total', 12);
          yield* craftComputed('label', function* () {
            return yield* t('total', { amount: yield* total() })();
          });
        });
      `);

      expect(messages).toEqual([
        {
          ruleId: SIDE_EFFECTS,
          message: expect.stringContaining('ClientCurrency'),
        },
      ]);
    });
  });
});

async function lintFixture(
  source: string,
  files: Record<string, string> = {},
  rules = [
    'no-craft-computed-side-effects',
    'prefer-computed-local-dependency',
  ],
) {
  const directory = await mkdtemp(join(repoRoot, '.tmp-computed-read-safety-'));
  tempDirectories.push(directory);

  await writeFile(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ES2022',
        module: 'preserve',
        moduleResolution: 'bundler',
        skipLibCheck: true,
        types: [],
        paths: {
          '@craft-ts/core/testing': [
            join(repoRoot, 'libs/core/src/testing.ts'),
          ],
          '@craft-ts/core/devtools': [
            join(repoRoot, 'libs/core/src/devtools.ts'),
          ],
          '@craft-ts/core/internal': [
            join(repoRoot, 'libs/core/src/internal.ts'),
          ],
          '@craft-ts/core': [join(repoRoot, 'libs/core/src/index.ts')],
          '@craft-ts/i18n': [join(repoRoot, 'libs/i18n/src/index.ts')],
          '@craft-ts/component': [
            join(repoRoot, 'libs/component/src/index.ts'),
          ],
          '@craft-ts/style': [join(repoRoot, 'libs/style/src/index.ts')],
        },
      },
      include: ['fixture.ts', ...Object.keys(files)],
    }),
  );
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(directory, name), content);
  }
  await writeFile(join(directory, 'fixture.ts'), source);

  const linter = new RuleLinter({
    cwd: directory,
    plugins: { 'craft-ts': require('./index.cjs') },
    rules: Object.fromEntries(
      rules.map((rule) => [`craft-ts/${rule}`, 'error']),
    ),
  });

  const [result] = linter.lintFiles(['fixture.ts']);
  return result.messages.map(({ ruleId, message }) => ({ ruleId, message }));
}

describe('a generator declared in the file', () => {
  const fixture = (
    helpers: string,
    call: string,
    { imports = '', files = {} } = {},
  ) =>
    lintFixture(
      `
        import { craftComputed, craftService, state } from '@craft-ts/core';
        ${imports}
        export const { Cart } = craftService({ name: 'Cart', providedIn: 'global' }, function* () {
          const rows = yield* state('rows', [1, 2]);
          ${helpers}
          yield* craftComputed('total', function* () {
            return ${call};
          });
        });
      `,
      files,
    );

  const refused = [
    { ruleId: SIDE_EFFECTS, message: expect.stringContaining('`run()`') },
  ];

  it.each([
    [
      'a declaration that only reads',
      `function* run() {
        let sum = 0;
        for (const row of yield* rows()) sum += Math.abs(row);
        return sum;
      }`,
    ],
    [
      'a function expression calling another one',
      `function* first(values: number[]) { return values[0]; }
       const run = function* () {
         return yield* first(yield* rows());
       };`,
    ],
    [
      'a recursive read',
      `function* run(depth = 1): Generator<any, number, any> {
        return depth ? yield* run(depth - 1) : (yield* rows()).length;
      }`,
    ],
  ])('accepts %s', async (_, helpers) => {
    expect(await fixture(helpers, 'yield* run()')).toEqual([]);
  });

  it.each([
    [
      'writes',
      `function* run(list: { set(value: number[]): unknown }) { list.set([]); return 0; }`,
    ],
    [
      'writes through another local generator',
      `function* reset(list: { set(value: number[]): unknown }) { list.set([]); }
       function* run(list: { set(value: number[]): unknown }) { yield* reset(list); return 0; }`,
    ],
    [
      'assigns a variable of the file',
      `let count = 0;
       function* run(_: unknown) { count += 1; return count; }`,
    ],
  ])('refuses a generator that %s', async (_, helpers) => {
    expect(await fixture(helpers, 'yield* run(rows as never)')).toEqual(
      refused,
    );
  });

  it('refuses an imported generator, whose body it does not read', async () => {
    expect(
      await fixture('', 'yield* run()', {
        imports: `import { run } from './run';`,
        files: { 'run.ts': 'export function* run() { return 0; }' },
      }),
    ).toEqual(refused);
  });
});
