import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RuleLinter, type RuleResult } from './rule-linter';
import { createRequire } from 'node:module';
import { withComponentImports } from './with-component-imports';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');

async function lint(code: string, rule: string) {
  const linter = new RuleLinter({
    plugins: { 'craft-ts': plugin },
    rules: { [`craft-ts/${rule}`]: 'error' },
  });
  return linter.lintText(withComponentImports(code), 'fixture.ts');
}

function messages(result: RuleResult) {
  return result.messages.map((message) => message.message);
}

const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

async function lintTree(files: Record<string, string>, rule: string) {
  const root = await mkdtemp(join(tmpdir(), 'craft-a11y-'));
  tempDirectories.push(root);
  for (const [relative, source] of Object.entries(files)) {
    const filePath = join(root, relative);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, source.trimStart(), 'utf8');
  }
  const linter = new RuleLinter({
    cwd: root,
    plugins: { 'craft-ts': plugin },
    rules: { [`craft-ts/${rule}`]: 'error' },
  });
  const results = linter.lintFiles(['**/*.ts']);
  return results.flatMap((result) =>
    result.messages.map((message) => message.message),
  );
}

describe('craft-ts a11y', () => {
  describe('prefer-named-html-helpers', () => {
    it('rejects h() when a named helper exists', async () => {
      const [result] = await lint(
        `h('img', { alt: '' });`,
        'prefer-named-html-helpers',
      );
      expect(messages(result)).toEqual([
        "Use the named helper img(...) instead of h('img'). Named helpers carry a11y types and lint.",
      ]);
    });

    it('allows h() for tags without a helper', async () => {
      const [result] = await lint(
        `h('em', 'now');`,
        'prefer-named-html-helpers',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('img-has-alt', () => {
    it('rejects img without alt, including via h()', async () => {
      const [result] = await lint(
        `img({ src: 'x.png' }); h('img', { src: 'y.png' });`,
        'img-has-alt',
      );
      expect(messages(result)).toEqual([
        "<img> must have an alt attribute (use alt: '' for decorative images).",
        "<img> must have an alt attribute (use alt: '' for decorative images).",
      ]);
    });

    it('allows empty decorative alt', async () => {
      const [result] = await lint(
        `img({ src: 'x.png', alt: '' });`,
        'img-has-alt',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('control-has-accessible-name', () => {
    it('rejects a nameless button', async () => {
      const [result] = await lint(
        `button({ type: 'button' });`,
        'control-has-accessible-name',
      );
      expect(messages(result)[0]).toContain(
        '<button> must have an accessible name',
      );
    });

    it('allows a button with text children', async () => {
      const [result] = await lint(
        `button({ type: 'button' }, 'Save');`,
        'control-has-accessible-name',
      );
      expect(result.messages).toEqual([]);
    });

    it('allows a button whose name is an ifNode', async () => {
      const [result] = await lint(
        `button({ type: 'button' }, ifNode(loading, () => 'Saving', () => 'Save'));`,
        'control-has-accessible-name',
      );
      expect(result.messages).toEqual([]);
    });

    it('allows aria-label', async () => {
      const [result] = await lint(
        `button({ type: 'button', 'aria-label': 'Close' });`,
        'control-has-accessible-name',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('label-has-associated-control', () => {
    it('rejects a label with neither htmlFor nor a nested control', async () => {
      const [result] = await lint(
        `label('Email');`,
        'label-has-associated-control',
      );
      expect(messages(result)).toEqual([
        'label must be associated with a labelable element: wrap a button, input (not type=hidden), meter, output, progress, select, or textarea, or set htmlFor to its id. An element with only a role (e.g. div role=switch) is not labelable; use the native element instead.',
      ]);
    });

    it('allows wrapping and htmlFor', async () => {
      const [result] = await lint(
        `label([input({ id: 'email' })]); label({ htmlFor: 'name' }, 'Name'); input({ id: 'name' });`,
        'label-has-associated-control',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('no-noninteractive-element-interactions', () => {
    it('rejects click on a div', async () => {
      const [result] = await lint(
        `div({ click: () => undefined }, 'press');`,
        'no-noninteractive-element-interactions',
      );
      expect(messages(result)[0]).toContain('Do not add click to <div>');
    });

    it('allows an explicit widget pattern', async () => {
      const [result] = await lint(
        `div({ role: 'button', tabIndex: 0, click: () => undefined, keydown: () => undefined }, 'press');`,
        'no-noninteractive-element-interactions',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('no-noninteractive-element-interactions on composite widgets', () => {
    const rule = 'no-noninteractive-element-interactions';

    it('accepts the keyboard on a composite container that shows its focus', async () => {
      const [result] = await lint(
        `
          import { button, div, li, table, tr, td, ul } from '@craft-ts/component';
          ul({ role: 'tree', tabIndex: 0, keydown }, items);
          div({ role: 'grid', 'aria-activedescendant': active, keydown }, rows);
          ul({ role: 'tree', keydown }, li({ role: 'treeitem', tabIndex: 0 }, 'a'));
          div({ role: 'tablist', keydown }, [button({ role: 'tab' }, 'a')]);
          tr({ role: 'row', tabIndex: -1, keydown }, td('a'));
          div({ role: 'menubar', keydown }, forNode(items, function* (item) {
            return button({ type: 'button' }, item);
          }));
          div({ role: 'radiogroup', tabIndex: 0, keydown }, 'a');
          div({ role: 'treegrid', tabIndex: 0, keydown }, 'a');
          div({ role: 'gridcell', tabIndex: 0, keydown }, 'a');
        `,
        rule,
      );
      expect(result.messages).toEqual([]);
    });

    it('keeps refusing a container nothing can focus, and an item without tabIndex', async () => {
      const [result] = await lint(
        `
          import { div, li, ul, span } from '@craft-ts/component';
          ul({ role: 'tree', keydown }, li('a'));
          div({ role: 'grid', keydown }, span('a'));
          li({ role: 'treeitem', keydown }, button({ type: 'button' }, 'x'));
          div({ tabIndex: 0, keydown }, 'a');
          div({ role: 'group', tabIndex: 0, keydown }, 'a');
        `,
        rule,
      );
      expect(result.messages).toHaveLength(5);
    });
  });

  describe('anchor-has-href', () => {
    it('rejects a bare anchor', async () => {
      const [result] = await lint(`a('Home');`, 'anchor-has-href');
      expect(messages(result)[0]).toContain('<a> must have href');
    });

    it('allows href and a CraftRouterLink directive', async () => {
      const [result] = await lint(
        `a({ href: '/' }, 'Home'); a({}, 'Home').pipe(CraftRouterLink({ to: 'home' }));`,
        'anchor-has-href',
      );
      expect(result.messages).toEqual([]);
    });

    it('allows a named link, answered by its route', async () => {
      const [result] = await lint(
        `a('openHome', {}, 'Home'); a('back', null, 'Back'); a({}, 'Home');`,
        'anchor-has-href',
      );
      expect(messages(result)).toHaveLength(1);
      expect(messages(result)[0]).toContain('name its navigation');
    });
  });

  describe('anchor-has-href, on an address the types refuse', () => {
    it('says every way to give a link its address', async () => {
      const [result] = await lint(
        `div([a({}, 'Home'), a({ href: undefined }, 'Home'), h('a', 'Home')]);`,
        'anchor-has-href',
      );
      expect(messages(result)).toHaveLength(3);
      for (const message of messages(result)) {
        expect(message).toContain('href');
        expect(message).toContain('name its navigation');
        expect(message).toContain('.pipe(CraftRouterLink(');
      }
    });

    it('asks to move the href of attrs, with or without a name', async () => {
      const [result] = await lint(
        `a({ attrs: { href: '/x' } }, 'X');
         a('go', { attrs: { 'data-key': 'k', href: link } }, 'X');
         h('a', { attrs: { href: '/x' } }, 'X');`,
        'anchor-has-href',
      );
      expect(messages(result)).toHaveLength(3);
      for (const message of messages(result)) {
        expect(message).toContain('beside attrs');
      }
    });

    it('allows the other attributes', async () => {
      const [result] = await lint(
        `a({ attrs: { 'aria-current': 'page' }, href: '/x' }, 'X');
         link({ attrs: { href: '/x.css' } });`,
        'anchor-has-href',
      );
      expect(messages(result)).toEqual([]);
    });
  });

  describe('button-has-type', () => {
    it('requires type', async () => {
      const [result] = await lint(`button('Save');`, 'button-has-type');
      expect(messages(result)[0]).toContain('button() must set type');
    });

    it('allows an explicit type', async () => {
      const [result] = await lint(
        `button({ type: 'submit' }, 'Save');`,
        'button-has-type',
      );
      expect(result.messages).toEqual([]);
    });

    it('fixes a missing type', async () => {
      const linter = new RuleLinter({
        fix: true,
        plugins: { 'craft-ts': plugin },
        rules: { 'craft-ts/button-has-type': 'error' },
      });
      const [result] = linter.lintText(
        withComponentImports(`button('Save');`),
        'fixture.ts',
      );
      expect(result.output).toContain("type: 'button'");
    });
  });

  describe('iframe-has-title', () => {
    it('requires title', async () => {
      const [result] = await lint(
        `iframe({ src: 'about:blank' });`,
        'iframe-has-title',
      );
      expect(messages(result)[0]).toContain('<iframe> must have a title');
    });
  });

  describe('heading-has-content', () => {
    it('rejects empty headings', async () => {
      const [result] = await lint(
        `h1(); heading({ class: 'x' });`,
        'heading-has-content',
      );
      expect(messages(result)).toHaveLength(2);
    });

    it('allows text', async () => {
      const [result] = await lint(
        `h1('Title'); heading('Title');`,
        'heading-has-content',
      );
      expect(result.messages).toEqual([]);
    });

    it('allows a generator child', async () => {
      const [result] = await lint(
        `heading(function* () { return title(); });`,
        'heading-has-content',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('no-positive-tabindex', () => {
    it('rejects tabIndex > 0', async () => {
      const [result] = await lint(
        `button({ type: 'button', tabIndex: 2 }, 'Go');`,
        'no-positive-tabindex',
      );
      expect(messages(result)[0]).toContain(
        'tabIndex must not be greater than 0',
      );
    });
  });

  describe('valid-aria', () => {
    it('rejects unknown aria attributes', async () => {
      const [result] = await lint(`div({ 'aria-foo': 'x' });`, 'valid-aria');
      expect(messages(result)[0]).toContain('not a valid ARIA attribute');
    });

    it('allows aria-label', async () => {
      const [result] = await lint(
        `div({ 'aria-label': 'Panel' });`,
        'valid-aria',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('role-has-required-aria', () => {
    it('requires aria-checked on checkbox role', async () => {
      const [result] = await lint(
        `div({ role: 'checkbox' });`,
        'role-has-required-aria',
      );
      expect(messages(result)[0]).toContain('aria-checked');
    });
  });

  describe('role-has-required-aria with a native state', () => {
    it('accepts native controls, whose checked and value are the state', async () => {
      const [result] = await lint(
        `
          import { input, h } from '@craft-ts/component';
          input({ type: 'checkbox', role: 'switch' });
          input({ type: 'checkbox', role: 'menuitemcheckbox' });
          input({ type: 'radio', role: 'radio' });
          input({ type: 'radio', role: 'menuitemradio' });
          input({ type: 'range', role: 'slider' });
          h('input', { type: 'checkbox', role: 'switch' });
        `,
        'role-has-required-aria',
      );
      expect(result.messages).toEqual([]);
    });

    it('keeps requiring the state where the element has none', async () => {
      const [result] = await lint(
        `
          import { div, input } from '@craft-ts/component';
          div({ role: 'switch' });
          input({ type: 'text', role: 'switch' });
          input({ type: 'radio', role: 'switch' });
          input({ type: kind, role: 'switch' });
        `,
        'role-has-required-aria',
      );
      expect(result.messages).toHaveLength(4);
    });
  });

  describe('target-blank-noopener', () => {
    it('requires noopener', async () => {
      const [result] = await lint(
        `a({ href: 'https://x', target: '_blank' }, 'x');`,
        'target-blank-noopener',
      );
      expect(messages(result)[0]).toContain('noopener');
    });

    it('allows noreferrer', async () => {
      const [result] = await lint(
        `a({ href: 'https://x', target: '_blank', rel: 'noreferrer' }, 'x');`,
        'target-blank-noopener',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('prefer-relative-heading', () => {
    it('rejects absolute heading helpers', async () => {
      const [result] = await lint(`h2('Section');`, 'prefer-relative-heading');
      expect(messages(result)[0]).toContain('Use heading(...)');
    });
  });

  describe('require-route-heading-outline', () => {
    it('does not report an unresolved lazy import in a virtual file', async () => {
      const [result] = await lint(
        `craftRoutes('demo', [{ path: 'x', loadComponent: () => import('./page').then(m => m.Page) }]);`,
        'require-route-heading-outline',
      );
      expect(result.messages).toEqual([]);
    });

    it('rejects an inline factory without heading', async () => {
      const [result] = await lint(
        `craftRoutes('demo', [{ path: 'x', loadComponent: () => div('page') }]);`,
        'require-route-heading-outline',
      );
      expect(messages(result)[0]).toContain('heading(');
    });

    it('rejects headingSection-only inline factories', async () => {
      const [result] = await lint(
        `craftRoutes('demo', [{ path: 'x', loadComponent: () => headingSection([div('page')]) }]);`,
        'require-route-heading-outline',
      );
      expect(messages(result)[0]).toContain('heading(');
    });

    it('accepts an inline factory that calls heading()', async () => {
      const [result] = await lint(
        `craftRoutes('demo', [{ path: 'x', loadComponent: () => heading('Page') }]);`,
        'require-route-heading-outline',
      );
      expect(result.messages).toEqual([]);
    });

    it('rejects a lazy loadComponent whose module does not call heading()', async () => {
      const found = await lintTree(
        {
          'app.routes.ts': `
            export const { demoRoutes } = craftRoutes('demo', [
              { path: 'x', loadComponent: () => import('./page').then((m) => m.Page) },
            ]);
          `,
          'page.ts': `export const Page = craftComponent('Page', () => div('page'));`,
        },
        'require-route-heading-outline',
      );
      expect(found.some((message) => message.includes('heading('))).toBe(true);
    });

    it('accepts a lazy loadCraftComponent whose module calls heading()', async () => {
      const found = await lintTree(
        {
          'app.routes.ts': `
            export const { demoRoutes } = craftRoutes('demo', [
              { path: 'x', ...loadCraftComponent(() => import('./page').then((m) => m.Page)) },
            ]);
          `,
          'page.ts': `export const Page = craftComponent('Page', () => heading('Page'));`,
        },
        'require-route-heading-outline',
      );
      expect(found).toEqual([]);
    });

    it('rejects craftRoute(...loadCraftComponent) without heading()', async () => {
      const found = await lintTree(
        {
          'app.routes.ts': `
            export const { demoRoutes } = craftRoutes('demo', [
              craftRoute('x', { ...loadCraftComponent(() => import('./page').then((m) => m.Page)) }),
            ]);
          `,
          'page.ts': `export const Page = craftComponent('Page', () => div('page'));`,
        },
        'require-route-heading-outline',
      );
      expect(found.some((message) => message.includes('heading('))).toBe(true);
    });

    const titled = `const Page = craftComponent('Page', () => heading('Page'));`;
    const untitled = `const Page = craftComponent('Page', () => div('Page'));`;
    const routes = (entry: string) => `craftRoutes('demo', [${entry}]);`;

    it.each([
      [
        'an async factory',
        `${titled} ${routes(`craftRoute('x', { ...loadCraftComponent(async () => Page) })`)}`,
      ],
      [
        'a synchronous loadComponent',
        `${titled} ${routes(`{ path: 'x', loadComponent: () => Page }`)}`,
      ],
      [
        'a block body',
        `${titled} ${routes(`craftRoute('x', { ...loadCraftComponent(async () => { return Page; }) })`)}`,
      ],
      [
        'a named factory',
        `${titled} const load = async () => Page; ${routes(`craftRoute('x', { ...loadCraftComponent(load) })`)}`,
      ],
      [
        'a factory declared as a function',
        `${titled} function load() { return Page; } ${routes(`{ path: 'x', loadComponent: load }`)}`,
      ],
    ])('follows a local component through %s', async (_, code) => {
      const [result] = await lint(code, 'require-route-heading-outline');
      expect(result.messages).toEqual([]);
    });

    it.each([
      [
        'a local component without heading()',
        `${untitled} ${routes(`craftRoute('x', { ...loadCraftComponent(async () => Page) })`)}`,
      ],
      [
        'a named factory without heading()',
        `${untitled} const load = async () => Page; ${routes(`craftRoute('x', { ...loadCraftComponent(load) })`)}`,
      ],
      [
        'a function factory without heading()',
        `${untitled} function load() { return Page; } ${routes(`{ path: 'x', loadComponent: load }`)}`,
      ],
    ])('rejects %s', async (_, code) => {
      const [result] = await lint(code, 'require-route-heading-outline');
      expect(messages(result)[0]).toContain('heading(');
    });

    it('checks the module a named factory imports', async () => {
      const found = await lintTree(
        {
          'app.routes.ts': `
            const load = () => import('./page').then((m) => m.Page);
            craftRoutes('demo', [craftRoute('x', { ...loadCraftComponent(load) })]);
          `,
          'page.ts': `export const Page = craftComponent('Page', () => div('page'));`,
        },
        'require-route-heading-outline',
      );
      expect(found.some((message) => message.includes('heading('))).toBe(true);
    });
  });

  describe('require-outlet-heading-section', () => {
    it('allows a shell outlet without heading()', async () => {
      const [result] = await lint(
        `craftComponent('App', () => main({ id: 'main' }, CraftRouterOutlet()));`,
        'require-outlet-heading-section',
      );
      expect(result.messages).toEqual([]);
    });

    it('rejects heading() above an unwrapped outlet', async () => {
      const [result] = await lint(
        `craftComponent('App', () => [heading('App'), main(CraftRouterOutlet())]);`,
        'require-outlet-heading-section',
      );
      expect(messages(result)[0]).toContain('headingSection');
    });

    it('accepts a layout that wraps the outlet in headingSection', async () => {
      const [result] = await lint(
        `craftComponent('Layout', () => [heading('Layout'), headingSection([CraftRouterOutlet()])]);`,
        'require-outlet-heading-section',
      );
      expect(result.messages).toEqual([]);
    });

    it('rejects a headingSection around the outlet without heading()', async () => {
      const [result] = await lint(
        `craftComponent('Layout', () => headingSection([CraftRouterOutlet()]));`,
        'require-outlet-heading-section',
      );
      expect(messages(result)[0]).toContain('heading(');
    });
  });

  describe('no-heading-level-skip', () => {
    it('rejects h1 followed by h3 in a craftComponent template', async () => {
      const [result] = await lint(
        `craftComponent('Page', () => [h1('A'), h3('C')]);`,
        'no-heading-level-skip',
      );
      expect(messages(result)[0]).toContain('Heading level skips');
    });
  });

  it('exports the a11y preset as error', () => {
    expect(plugin.configs.a11y.rules['craft-ts/img-has-alt']).toBe('error');
    expect(plugin.configs.a11y.rules['craft-ts/button-has-type']).toBe('error');
    expect(
      plugin.configs.a11y.rules['craft-ts/require-outlet-heading-section'],
    ).toBe('error');
  });
});

describe('elements are the ones imported from @craft-ts/component', () => {
  const rules = [
    'control-has-accessible-name',
    'label-has-associated-control',
    'button-has-type',
    'anchor-has-href',
    'img-has-alt',
    'iframe-has-title',
    'heading-has-content',
    'require-i18n-text',
    'require-interactive-local-name',
  ];

  async function reported(files: Record<string, string>) {
    const found: string[] = [];
    for (const rule of rules) {
      const result = await lintTree(files, rule);
      if (result.length) found.push(rule);
    }
    return found;
  }

  const calls =
    "label('Name'); button({}); a({}); img({}); iframe({}); h1([]);";

  it('ignores a parameter or another module of the same name', async () => {
    expect(
      await reported({
        'src/page.ts': `
          export const render = (
            label: (value: string) => void,
            button: (value: object) => void,
            a: (value: object) => void,
            img: (value: object) => void,
            iframe: (value: object) => void,
            h1: (value: unknown[]) => void,
          ) => { ${calls} };
        `,
      }),
    ).toEqual([]);
    expect(
      await reported({
        'src/domain.ts':
          'export const label = 0, button = 0, a = 0, img = 0, iframe = 0, h1 = 0;',
        'src/page.ts': `
          import { label, button, a, img, iframe, h1 } from './domain';
          ${calls}
        `,
      }),
    ).toEqual([]);
  });

  it('reports aliased helpers', async () => {
    expect(
      await reported({
        'src/page.ts': `
          import { button as press } from '@craft-ts/component';
          press({});
        `,
      }),
    ).toEqual([
      'control-has-accessible-name',
      'button-has-type',
      'require-interactive-local-name',
    ]);
  });

  it.each([
    ['./ui', {}],
    ['./ui/index.js', {}],
    [
      '@app/ui',
      {
        'tsconfig.base.json': `{
          // aliases
          "compilerOptions": { "paths": { "@app/*": ["./src/*"] } },
        }`,
        'tsconfig.json': '{ "extends": "./tsconfig.base.json" }',
      },
    ],
  ])(
    'follows a re-export of the project through %s',
    async (source, config) => {
      expect(
        await reported({
          ...config,
          'src/ui/index.ts': "export * from './elements';",
          'src/ui/elements.ts':
            "export { button as press } from '@craft-ts/component';",
          'src/page.ts': `
          import { press } from '${source}';
          press({});
        `,
        }),
      ).toContain('button-has-type');
    },
  );

  it('follows the files of @craft-ts/component itself', async () => {
    const files = {
      'src/lib/hyperscript.ts': 'export const button = createHelper();',
      'src/lib/page.ts': `
        import { button } from './hyperscript';
        button({});
      `,
    };
    expect(
      await reported({
        ...files,
        'package.json': '{ "name": "@craft-ts/component" }',
      }),
    ).toContain('button-has-type');
    expect(
      await reported({ ...files, 'package.json': '{ "name": "my-app" }' }),
    ).toEqual([]);
  });
});
