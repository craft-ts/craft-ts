import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');

function lint(source: string): number[] {
  const linter = new RuleLinter({
    plugins: { 'craft-ts': plugin },
    rules: { 'craft-ts/no-state-facade': 'error' },
  });
  const [result] = linter.lintText(source, 'fixture.ts');
  return result.messages.map(({ line }) => line);
}

describe('no-state-facade', () => {
  it('accepts intersections whose parts list no members', () => {
    expect(
      lint(`
        export type Tagged = (() => number) & { readonly tag: true };
        export type Named = (() => number) & Labelled;
        export type Keys = (() => number) & keyof Labelled;
        export type Mapped = (() => number) & { [K in 'set']: number };
        export type Plain = Labelled & Other;
      `),
    ).toEqual([]);
  });

  it('still reports facades next to such parts', () => {
    expect(
      lint(`export type Tagged = (() => number) & { readonly tag: true };
export type Facade = (() => number) & Labelled & { set(value: number): void };
export type Literal = { (): number; update(value: number): void };
export interface Callable { (): number; set(value: number): void }`),
    ).toEqual([2, 3, 4]);
  });
});
