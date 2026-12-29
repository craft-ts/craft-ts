import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { assertNoEventOnlyCraftMethods } from '../scripts/architecture-graph';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./no-event-only-craft-method.cjs');

/** How many wrappers the lint and the graph check report in one source. */
async function counts(source: string) {
  const directory = await mkdtemp(join(tmpdir(), 'event-only-parity-'));
  try {
    await writeFile(join(directory, 'fixture.ts'), source);
    const tsConfigFilePath = join(directory, 'tsconfig.json');
    await writeFile(tsConfigFilePath, '{ "files": ["fixture.ts"] }');
    const lint = new RuleLinter({
      cwd: directory,
      plugins: { local: { rules: { rule } } },
      rules: { 'local/rule': 'error' },
    })
      .lintFiles(['fixture.ts'])
      .flatMap((result) => result.messages).length;
    let graph = 0;
    try {
      assertNoEventOnlyCraftMethods({
        version: 1,
        rootDir: directory,
        tsConfigFilePath,
        nodes: [],
        edges: [],
      });
    } catch (error) {
      graph = (error as Error).message.split('\n').length;
    }
    return { lint, graph };
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
}

const method = (parameter: string, body: string) =>
  `craftMethod('m', function* (${parameter}) { ${body} });`;

describe('no-event-only-craft-method parity with the architecture check', () => {
  it.each([
    method('event: Event', 'event.preventDefault(); yield* nav.toggle();'),
    method('event?: Event', 'event?.stopPropagation(); yield* nav.toggle();'),
    method(
      'event: Event = fallback',
      'event.stopImmediatePropagation(); yield* nav.toggle(event);',
    ),
    method('event = fallback', 'event.preventDefault(); return nav.toggle();'),
    method(
      'event: Event, extra: number',
      'event.preventDefault(); event.stopPropagation(); toggle();',
    ),
    method('event: Event', 'event.preventDefault(); return yield* toggle();'),
    method('event: Event', 'event.preventDefault(); yield toggle();'),
    method('event: Event', 'event.preventDefault(); nav!.toggle();'),
    method('event: Event', 'event.preventDefault(); this.nav?.toggle();'),
    `craftMethod('m', (event: Event) => { event.preventDefault(); toggle(); });`,
    `import { craftMethod as method } from '@craft-ts/core';
     method('m', function* (event: Event) {
       event.preventDefault(); yield* toggle();
     });`,
  ])('reports like the architecture check: %s', async (source) => {
    expect(await counts(source)).toEqual({ lint: 1, graph: 1 });
  });
});
