import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const tempDirectories: string[] = [];

const TYPES = `
declare const OUTPUT_BRAND: unique symbol;
type Output<H extends (...args: any[]) => unknown> = H & { readonly [OUTPUT_BRAND]: H };
type Inputs = {
  readonly press: Output<() => void>;
  readonly pick: Output<(id: string) => void>;
  readonly move?: Output<(position: number) => void>;
  readonly load: () => void;
};
declare const inputs: Inputs;
declare function next(): number;
`;

afterEach(async () => {
  await Promise.all(
    tempDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

async function lint(source: string) {
  const directory = await mkdtemp(join(tmpdir(), 'require-emit-output-'));
  tempDirectories.push(directory);
  await writeFile(join(directory, 'types.d.ts'), TYPES);
  await writeFile(join(directory, 'fixture.ts'), source);
  await writeFile(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { strict: true },
      include: ['*.ts'],
    }),
  );
  const linter = new RuleLinter({
    cwd: directory,
    fix: true,
    plugins: { 'craft-ts': plugin },
    rules: { 'craft-ts/require-emit-output': 'error' },
  });
  const [result] = linter.lintFiles(['fixture.ts']);
  return result;
}

describe('require-emit-output', () => {
  it('is enabled by the recommended preset', () => {
    expect(
      plugin.configs.recommended.rules['craft-ts/require-emit-output'],
    ).toBe('error');
  });

  it('rewrites the calls of a generator and imports the helper once', async () => {
    const { output, messages } =
      await lint(`import { craftMethod } from '@craft-ts/core';

export function* click(inputs: Inputs, id: string) {
  inputs.press();
  inputs.pick(id);
  inputs.move?.(1);
}
`);

    expect(output)
      .toBe(`import { craftMethod, emitOutput } from '@craft-ts/core';

export function* click(inputs: Inputs, id: string) {
  yield* emitOutput(inputs.press);
  yield* emitOutput(inputs.pick, id);
  yield* emitOutput(inputs.move, 1);
}
`);
    expect(messages).toEqual([]);
  });

  it('adds the import when the file has none and reuses an alias', async () => {
    const added = await lint(`export function* click(inputs: Inputs) {
  const { press } = inputs;
  press();
}
`);
    expect(added.output).toContain(
      "import { emitOutput } from '@craft-ts/core';",
    );
    expect(added.output).toContain('yield* emitOutput(press);');

    const aliased =
      await lint(`import { emitOutput as emit } from '@craft-ts/core';
export function* click(inputs: Inputs) {
  inputs.press();
}
`);
    expect(aliased.output).toContain('yield* emit(inputs.press);');
  });

  it('reports without a fix where yield* would be wrong', async () => {
    const source = `export const click = (inputs: Inputs) => inputs.press();
export function plain(inputs: Inputs) {
  inputs.press();
}
export function* used(inputs: Inputs) {
  return [inputs.press()];
}
export function* lazy(inputs: Inputs) {
  inputs.move?.(next());
}
`;
    const { output, messages } = await lint(source);

    expect(output ?? source).toBe(source);
    expect(messages.map(({ messageId }) => messageId)).toEqual([
      'outsideGenerator',
      'outsideGenerator',
      'direct',
      'direct',
    ]);
  });

  it('leaves a plain callback and a consumed output alone', async () => {
    const { messages } =
      await lint(`import { emitOutput } from '@craft-ts/core';
export function* click(inputs: Inputs) {
  inputs.load();
  yield* emitOutput(inputs.press);
}
`);
    expect(messages).toEqual([]);
  });
});
