import { createRequire } from 'node:module';
import { parser } from 'typescript-eslint';
import { ESLint, type Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const ruleId = 'craft-ts/no-positional-form-binding-in-keyed-row';
const imports = `
import { forNode as rows, input } from '@craft-ts/component';
import { CraftFieldDirective as bindField } from '@craft-ts/core';`;

async function lint(code: string) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    fix: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: parser as unknown as Linter.Parser },
        plugins: { 'craft-ts': plugin },
        rules: { [ruleId]: plugin.configs.recommended.rules[ruleId] },
      },
    ],
  });
  const [result] = await eslint.lintText(code, { filePath: 'fixture.ts' });
  expect(result.output).toBeUndefined();
  return result.messages;
}

describe('no-positional-form-binding-in-keyed-row', () => {
  it.each([
    `rows(items, { track: row => row.id }, (_row, index) =>
      input({}).pipe(bindField(function* () { return fields.item(yield* index()).value; })));`,
    `rows(items, { track: row => { return row.key; } }, (_row, index) => {
      const selector = function* () {
        const position = yield* index();
        const field = fields.item(position).text;
        return field;
      };
      return input({}).pipe(bindField(selector));
    });`,
    `rows(items, { track: row => row.id }, (_row, index) =>
      input({}).pipe(bindField(fields.item(index()))));`,
  ])(
    'reports only a writable positional binding and offers no fix',
    async (code) => {
      const messages = await lint(imports + code);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        ruleId,
        messageId: 'positionalField',
        severity: 2,
      });
      expect(messages[0].message).toContain('same stable identity');
    },
  );

  it.each([
    `rows(items, { track: row => row.id }, (_row, index) => fields.item(index()));`,
    `rows(items, { track: (_row, offset) => offset }, (_row, index) => bindField(fields.item(index())));`,
    `rows(items, { track: row => row.id }, (row, _index) => bindField(forms.select(row.id)));`,
    `rows(items, { track: row => row.id }, (_row, _index) => bindField(fields.item(0)));`,
    `rows(items, { track: row => row.id }, (_row, index) => { const bindField = other; return bindField(fields.item(index())); });`,
    `rows(items, { track: row => row.id }, (_row, index) => { const select = (index: () => number) => fields.item(index()); return bindField(select(otherIndex)); });`,
    `rows(items, { track: row => row.id }, (_row, index) => bindField(() => findField(index())));`,
    `rows(items, { track: row => row.id }, (_row, index) => {
       const field = field.value;
       return bindField(field);
     });`,
    `rows(items, { track: row => row.id, ...options }, (_row, index) => bindField(fields.item(index())));`,
  ])(
    'does not report read-only, fixed-position, ID-based or unproven bindings',
    async (code) => {
      expect(await lint(imports + code)).toEqual([]);
    },
  );
});
