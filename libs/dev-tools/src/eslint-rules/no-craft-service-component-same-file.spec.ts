import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const rule = require('./no-craft-service-component-same-file.cjs');

describe('no-craft-service-component-same-file', () => {
  it('reports craftService and craftComponent declarations in the same file', async () => {
    const result = await lint(`
      import { craftComponent } from '@craft-ts/component';
      import { craftService } from '@craft-ts/core';

      const { DemoService } = craftService({ name: 'DemoService', scope: 'route' }, function* () {
        return {};
      });
      const DemoComponent = craftComponent('DemoComponent', () => []);
    `);

    expect(result.messages).toHaveLength(2);
    expect(result.messages.map(({ message }) => message)).toEqual([
      'Do not declare craftService and craftComponent in the same file. If the service is provided at route level while the component is lazy-loaded, co-location breaks lazy loading; keep them in separate files.',
      'Do not declare craftService and craftComponent in the same file. If the service is provided at route level while the component is lazy-loaded, co-location breaks lazy loading; keep them in separate files.',
    ]);
  });

  it('allows a service the component provides itself', async () => {
    const result = await lint(`
      import { craftComponent, withProviders } from '@craft-ts/component';
      import { craftService } from '@craft-ts/core';

      const { DemoView, provideDemoView } = craftService({ name: 'demoView', providedIn: 'toProvide' }, function* () {});
      const DemoComponent = craftComponent('DemoComponent', () => [])
        .pipe(other())
        .pipe(withProviders(() => [provideDemoView()]));
    `);

    expect(result.messages).toEqual([]);
  });

  it.each([
    ['withProviders', 'withProviders(() => [provideDemoView()])'],
    [
      'withProviders with inputs',
      'withProviders(({ id }) => [provideDemoView({ id })])',
    ],
    [
      'withDynamicProviders',
      'withDynamicProviders(() => ({ when: () => true, then: () => [provideDemoView()], else: () => [] }))',
    ],
  ])('allows a service provided through %s', async (_name, operator) => {
    const result = await lint(`
      import { craftComponent, withProviders, withDynamicProviders } from '@craft-ts/component';
      import { craftService } from '@craft-ts/core';

      const { DemoView, provideDemoView } = craftService({ name: 'demoView', providedIn: 'toProvide' }, function* () {});
      const DemoComponent = craftComponent('DemoComponent', () => []).pipe(${operator});
    `);

    expect(result.messages).toEqual([]);
  });

  it.each([
    [
      'an aliased Core operator',
      "import { craftComponent } from '@craft-ts/component'; import { withProviders as bind } from '@craft-ts/core';",
      'bind(() => [provideDemoView()])',
      0,
    ],
    [
      'a Core namespace operator',
      "import { craftComponent } from '@craft-ts/component'; import * as core from '@craft-ts/core';",
      "core['withProviders'](() => [provideDemoView()])",
      0,
    ],
    [
      'a local no-op with the operator name',
      "import { craftComponent } from '@craft-ts/component'; const withDynamicProviders = (_decide: unknown) => (component: unknown) => component;",
      'withDynamicProviders(() => ({ when: () => true, then: () => [provideDemoView()] }))',
      2,
    ],
  ])(
    'resolves the operator binding, not its name: %s',
    async (_name, imports, operator, expected) => {
      const result = await lint(`
        ${imports}
        import { craftService } from '@craft-ts/core';

        const { DemoView, provideDemoView } = craftService({ name: 'demoView', providedIn: 'toProvide' }, function* () {});
        const DemoComponent = craftComponent('DemoComponent', () => []).pipe(${operator});
      `);

      expect(result.messages).toHaveLength(expected);
    },
  );

  it('supports aliased and namespace imports', async () => {
    const result = await lint(`
      import { craftComponent as createComponent } from '@craft-ts/component';
      import * as core from '@craft-ts/core';

      const service = core.craftService({ name: 'Service', scope: 'global' }, () => ({}));
      const component = createComponent('Component', () => []);
    `);

    expect(result.messages).toHaveLength(2);
  });

  it('allows files that declare only one kind of Craft host', async () => {
    const serviceResult = await lint(`
      import { craftService } from '@craft-ts/core';

      const service = craftService({ name: 'Service', scope: 'global' }, () => ({}));
    `);
    const componentResult = await lint(`
      import { craftComponent } from '@craft-ts/component';

      const component = craftComponent('Component', () => []);
    `);

    expect(serviceResult.messages).toEqual([]);
    expect(componentResult.messages).toEqual([]);
  });

  it('ignores local functions with the same names', async () => {
    const result = await lint(`
      const craftService = () => ({});
      const craftComponent = () => ({});

      craftService();
      craftComponent();
    `);

    expect(result.messages).toEqual([]);
  });
});

async function lint(code: string) {
  const root = await mkdtemp(
    join(tmpdir(), 'no-craft-service-component-same-file-'),
  );
  try {
    await writeFile(join(root, 'input.ts'), code);
    const { ESLint } = await import('eslint');
    const eslint = new ESLint({
      cwd: root,
      overrideConfigFile: true,
      overrideConfig: [
        {
          files: ['**/*.ts'],
          languageOptions: {
            parser: tsParser as unknown as Linter.Parser,
            parserOptions: {
              ecmaVersion: 'latest',
              sourceType: 'module',
            },
          },
          plugins: { local: { rules: { localRule: rule as never } } },
          rules: { 'local/localRule': 'error' },
        },
      ],
    });
    const [result] = await eslint.lintFiles(['input.ts']);
    return result;
  } finally {
    await rm(root, { force: true, recursive: true });
  }
}
