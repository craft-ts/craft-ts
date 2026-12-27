import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';
import { createRequire } from 'node:module';
import { withComponentImports } from './with-component-imports';

const require = createRequire(import.meta.url);
const rule = require('./template-element-name-unique.cjs');

async function lint(code: string) {
  const linter = new RuleLinter({
    plugins: { local: { rules: { 'template-element-name-unique': rule } } },
    rules: { 'local/template-element-name-unique': 'error' },
  });
  return linter.lintText(withComponentImports(code), 'fixture.ts');
}

describe('template-element-name-unique', () => {
  it('reports duplicate names across conditional branches', async () => {
    const [result] = await lint(`
      const component = craftComponent('Demo', () =>
        ifNode(condition, () => button('save', {}, 'a'), () => button('save', {}, 'b'))
      );
    `);

    expect(result.messages.map((message) => message.message)).toEqual([
      'The template element name "button:save" is declared more than once in this component.',
    ]);
  });

  it('allows the same local name in separate component templates', async () => {
    const [result] = await lint(`
      const child = craftComponent('Child', () => button('save', {}, 'child'));
      const parent = craftComponent('Parent', () => button('save', {}, 'parent'));
    `);

    expect(result.messages).toEqual([]);
  });

  it('requires a statically resolvable name in the named form', async () => {
    const [result] = await lint(`
      const name = 'save';
      const component = craftComponent('Demo', () => button(name, {}, 'save'));
    `);

    expect(result.messages.map((message) => message.message)).toEqual([
      'Craft template element names must be string literals that can be resolved statically.',
    ]);
  });
});
