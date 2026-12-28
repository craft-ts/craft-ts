import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const ruleName = 'craft-ts/no-ambient-tsrx-module';

const lint = (code: string) =>
  new RuleLinter({
    plugins: { 'craft-ts': plugin },
    rules: { [ruleName]: 'error' },
  }).lintText(code)[0].messages;

describe('no-ambient-tsrx-module', () => {
  it('is an error in the recommended preset', () => {
    expect(plugin.configs.recommended.rules[ruleName]).toBe('error');
  });

  it.each([
    ['the shorthand', "declare module '*.tsrx';"],
    ['a typed body', "declare module '*.tsrx' { export const page: unknown; }"],
    ['a prefixed pattern', "declare module './pages/*.tsrx';"],
    ['one file', "declare module './page.tsrx';"],
    ['a shorter suffix', "declare module '*srx';"],
    ['the catch-all', "declare module '*';"],
    ['a folder of siblings', "declare module './pages/*';"],
    ['a folder above', "declare module '../*';"],
    ['an aliased extension', "declare module '@app/*.tsrx';"],
  ])('reports %s', (_name, code) => {
    expect(lint(code).map(({ messageId }) => messageId)).toEqual(['ambient']);
  });

  it.each([
    ['another extension', "declare module '*.css';"],
    ['virtual modules', "declare module 'virtual:*';"],
    [
      'typed virtual modules',
      "declare module 'virtual:*' { export const id: string; }",
    ],
    ['assets behind an alias', "declare module 'assets/*';"],
    ['a hidden-file prefix', "declare module '.cache*';"],
    ['a package', "declare module 'some-package';"],
    ['a namespace', 'declare namespace tsrx {}'],
    ['the global scope', 'export {};\ndeclare global { interface Window {} }'],
  ])('accepts %s', (_name, code) => {
    expect(lint(code)).toEqual([]);
  });
});
