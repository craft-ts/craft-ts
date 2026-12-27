import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const ruleName = 'craft-ts/no-generic-craft-component';

const lint = (code: string, fix = true) =>
  new RuleLinter({
    fix,
    plugins: { 'craft-ts': plugin },
    rules: { [ruleName]: 'error' },
  }).lintText(code)[0];

const IMPORT = "import { craftComponent, div } from '@craft-ts/component';";
const template = '<T,>(inputs: { a: T }) => div([])';

describe('no-generic-craft-component', () => {
  it('is an error in the recommended preset', () => {
    expect(plugin.configs.recommended.rules[ruleName]).toBe('error');
  });

  it.each([
    ['an arrow', template],
    ['a function', 'function <T>(inputs: { a: T }) { return div([]); }'],
    ['a generator', 'function* <T>(inputs: { a: T }) { return div([]); }'],
  ])('rewrites a local component declared with %s', (_name, written) => {
    const { output, messages } = lint(`${IMPORT}
const Table = craftComponent('Table', ${written});
Table({ a: 1 });`);

    expect(output)
      .toBe(`import { craftGenericComponent, callProps, div } from '@craft-ts/component';
const Table = craftGenericComponent('Table', ${written}, callProps);
Table({ a: 1 });`);
    expect(messages).toEqual([]);
  });

  it('adds the imports once for several components', () => {
    const { output, messages } = lint(`${IMPORT}
const First = craftComponent('First', ${template});
const Second = craftComponent('Second', ${template});`);

    expect(output)
      .toBe(`import { craftGenericComponent, callProps, div } from '@craft-ts/component';
const First = craftGenericComponent('First', ${template}, callProps);
const Second = craftGenericComponent('Second', ${template}, callProps);`);
    expect(messages).toEqual([]);
  });

  it('keeps craftComponent while another declaration uses it', () => {
    const { output } = lint(`${IMPORT}
const Table = craftComponent('Table', ${template});
const Plain = craftComponent('Plain', () => div([]));`);

    expect(output).toContain(
      'import { craftComponent, craftGenericComponent, callProps, div }',
    );
  });

  it.each([
    [
      'a const template of this file',
      `const named = ${template};\nconst Table = craftComponent('Table', named);`,
    ],
    [
      'a function declared in this file',
      "function* declared<T>(inputs: { a: T }) { return div([]); }\nconst Table = craftComponent('Table', declared);",
    ],
    [
      'an exported component',
      `export const Table = craftComponent('Table', ${template});`,
    ],
    [
      'a component exported later',
      `const Table = craftComponent('Table', ${template});\nexport { Table };`,
    ],
    [
      'a piped component',
      `const Table = craftComponent('Table', ${template}).pipe();`,
    ],
    [
      'a component handed to a function',
      `const Table = craftComponent('Table', ${template});\nsealComponent(Table);`,
    ],
  ])('reports %s', (_name, code) => {
    const { messages } = lint(`${IMPORT}\n${code}`, false);

    expect(messages.map(({ messageId }) => messageId)).toEqual(['generic']);
  });

  it.each([
    [
      'an exported component',
      `export const Table = craftComponent('Table', ${template});`,
    ],
    [
      'a piped component',
      `const Table = craftComponent('Table', ${template}).pipe();`,
    ],
    [
      'a name already taken',
      `const callProps = 1;\nconst Table = craftComponent('Table', ${template});`,
    ],
  ])('leaves %s unfixed', (_name, code) => {
    expect(lint(`${IMPORT}\n${code}`).output).toBeUndefined();
  });

  it('names the erased type parameters', () => {
    const { messages } = lint(`${IMPORT}
export const Grid = craftComponent('Grid', <Key, Row>(inputs: { k: Key; r: Row }) => div([]));`);

    expect(messages[0].message).toBe(
      "craftComponent erases the type parameters of its template: `Key, Row` becomes `unknown` at each call. Declare it with craftGenericComponent('Grid', template, callProps).",
    );
  });

  it.each([
    [
      'an imported template',
      "import { rows } from './x';\nconst Table = craftComponent('Table', rows);",
    ],
    [
      'an inner generic',
      "const Plain = craftComponent('Plain', (inputs: { a: string }) => div([[1].map(<V,>(v: V) => v)]));",
    ],
    [
      'a generic component',
      `craftGenericComponent('Table', ${template}, callProps);`,
    ],
    [
      'a local homonym',
      `function f(craftComponent) { craftComponent('Table', ${template}); }`,
    ],
  ])('accepts %s', (_name, code) => {
    expect(lint(`${IMPORT}\n${code}`).messages).toEqual([]);
  });
});
