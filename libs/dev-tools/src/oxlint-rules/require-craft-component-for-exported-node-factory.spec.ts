import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';
import { createRequire } from 'node:module';
import { withComponentImports } from './with-component-imports';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const rule = require('./require-craft-component-for-exported-node-factory.cjs');

const MESSAGE = (name: string) =>
  `Exported function "${name}" returns a Craft node directly. Wrap it in craftComponent(...) so Craft directives and composition can be applied.`;

async function lint(code: string) {
  const linter = new RuleLinter({
    plugins: {
      local: { rules: { 'exported-node-factory': rule } },
    },
    rules: { 'local/exported-node-factory': 'error' },
  });
  return linter.lintText(withComponentImports(code), 'fixture.ts');
}

describe('require-craft-component-for-exported-node-factory', () => {
  it('allows a local function returning a Craft node', async () => {
    const [result] = await lint(
      `function filterButton() { return button('filter'); }`,
    );
    expect(result.messages).toEqual([]);
  });

  it('rejects a directly exported function returning a Craft node', async () => {
    const [result] = await lint(
      `export function filterButton() { return button('filter'); }`,
    );
    expect(result.messages.map((message) => message.message)).toEqual([
      MESSAGE('filterButton'),
    ]);
  });

  it('rejects a function exported through an export list', async () => {
    const [result] = await lint(`
      function filterButton() { return button('filter'); }
      export { filterButton };
    `);
    expect(result.messages.map((message) => message.message)).toEqual([
      MESSAGE('filterButton'),
    ]);
  });

  it('rejects an exported arrow function returning a Craft node', async () => {
    const [result] = await lint(
      `export const filterButton = () => button('filter');`,
    );
    expect(result.messages.map((message) => message.message)).toEqual([
      MESSAGE('filterButton'),
    ]);
  });

  it('rejects a default-exported function', async () => {
    const [result] = await lint(
      `export default function filterButton() { return button('filter'); }`,
    );
    expect(result.messages.map((message) => message.message)).toEqual([
      MESSAGE('filterButton'),
    ]);
  });

  it('allows exported functions that do not return a Craft node directly', async () => {
    const [result] = await lint(`
      export function makeFilter() { return { name: 'all' }; }
      export function getButton() { return createButton(); }
    `);
    expect(result.messages).toEqual([]);
  });

  it('allows an exported craftComponent result', async () => {
    const [result] = await lint(`
      import { craftComponent } from '@craft-ts/component';
      export const FilterButton = craftComponent('FilterButton', () => button('filter'));
    `);
    expect(result.messages).toEqual([]);
  });

  describe('content received as an annotated parameter', () => {
    const TYPES = `import type { CraftNodeChild, CraftNodeChildren } from '@craft-ts/component';`;
    const reported = async (code: string) => {
      const [result] = await lint(`${TYPES}\n${code}`);
      return result.messages.map((message) => message.message);
    };

    it('names the correction', async () => {
      expect(
        await reported(
          `function page(title: string, body: CraftNodeChildren) { return section([h1(title), body]); }`,
        ),
      ).toEqual([
        'Function "page" places its parameter "body" in a template, but the annotation CraftNodeChildren erases what this content needs: a missing provider, an unanswered loading state or an uncaught exception is no longer reported. Make it a component with a content slot: craftComponent("Page", (inputs: { readonly body: ContentSlot }) => … renderContent(inputs.body) …), and pass body: content(() => …) at the call.',
      ]);
    });

    it.each([
      [
        'the only child',
        `const page = (body: CraftNodeChildren) => div(body);`,
      ],
      [
        'children after props',
        `const page = (body: CraftNodeChildren) => div({ class: 'a' }, body);`,
      ],
      [
        'a nested element',
        `const page = (body: CraftNodeChild) => div([section([body])]);`,
      ],
      [
        'spread children',
        `const page = (body: readonly CraftNodeChild[]) => div([...body]);`,
      ],
      [
        'rest children',
        `const page = (...body: CraftNodeChild[]) => div([...body]);`,
      ],
      [
        'a conditional child',
        `const page = (body?: CraftNodeChildren) => div([body ? body : null]);`,
      ],
      [
        'the callback of ifNode',
        `const page = (open: () => boolean, body: CraftNodeChildren) => div([ifNode(open, () => body)]);`,
      ],
      [
        'a returned list',
        `const page = (body: CraftNodeChild) => [h1('Title'), body];`,
      ],
      ['unknown content', `const page = (body: unknown[]) => div(body);`],
      [
        'content cast on the way',
        `const page = (body: unknown[]) => div(body as never);`,
      ],
      [
        'an options object',
        `const page = (options: { body: CraftNodeChildren }) => div([options.body]);`,
      ],
      [
        'a destructured interface',
        `interface PageOptions { readonly body: CraftNodeChildren }
         const page = ({ body: inner }: PageOptions) => div([inner]);`,
      ],
      [
        'an alias of the file',
        `type Body = CraftNodeChildren | undefined;
         const page = (body: Body) => div([body]);`,
      ],
      [
        'a function nested in a component',
        `import { craftComponent } from '@craft-ts/component';
         const Page = craftComponent('Page', () => {
           const card = (body: CraftNodeChildren) => section([body]);
           return div([card('a')]);
         });`,
      ],
    ])('reports %s', async (_case, code) => {
      expect(await reported(code)).toEqual([
        expect.stringContaining('places its parameter "body" in a template'),
      ]);
    });

    it('reports an exported function once, with the correction', async () => {
      expect(
        await reported(
          `export function page(body: CraftNodeChildren) { return div([body]); }`,
        ),
      ).toEqual([expect.stringContaining('ContentSlot')]);
    });

    it.each([
      [
        'a component with a content slot',
        `import { craftComponent, content, renderContent, type ContentSlot } from '@craft-ts/component';
         const Page = craftComponent('Page', (inputs: { readonly body: ContentSlot }) => section([renderContent(inputs.body)]));
         const Home = craftComponent('Home', () => Page({ body: content(() => p('Home')) }));`,
      ],
      [
        'a parameter that is text',
        `const page = (title: string) => div([title]);`,
      ],
      [
        'content that is not placed in an element',
        `const count = (body: CraftNodeChildren) => (Array.isArray(body) ? body.length : 1);`,
      ],
      [
        'a type of the same name from elsewhere',
        `type Body = string;
         const page = (body: Body) => div([body]);`,
      ],
      [
        'an unknown value that is only read',
        `const page = (error: unknown) => div([String(error)]);`,
      ],
    ])('allows %s', async (_case, code) => {
      expect(await reported(code)).toEqual([]);
    });
  });

  it('is enabled as an error in the recommended preset', () => {
    expect(
      plugin.configs.recommended.rules[
        'craft-ts/require-craft-component-for-exported-node-factory'
      ],
    ).toBe('error');
  });
});
