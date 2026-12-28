import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const ruleName = 'craft-ts/require-route-heading-outline';

let folder: string;

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'craft-heading-'));
  const pages = {
    'titled.tsrx': 'export default () => <heading class="t">Title</heading>;',
    'untitled.tsrx': 'export default () => <headingRoot>Title</headingRoot>;',
    'called.tsrx': "export default () => <div>{heading('Title')}</div>;",
    'tag.ts': "export const page = '<heading>';",
  };
  for (const [name, source] of Object.entries(pages))
    writeFileSync(join(folder, name), source);
  // The rule reads the file of the route module to resolve its imports.
  writeFileSync(join(folder, 'routes.ts'), '');
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const lint = (page: string) =>
  new RuleLinter({
    cwd: folder,
    plugins: { 'craft-ts': plugin },
    rules: { [ruleName]: 'error' },
  })
    .lintText(
      `craftRoutes('r', [{ path: 'p', loadComponent: () => import('./${page}') }]);`,
      'routes.ts',
    )[0]
    .messages.map(({ messageId }) => messageId);

describe('require-route-heading-outline on a .tsrx page', () => {
  it.each(['titled.tsrx', 'called.tsrx'])('accepts %s', (page) => {
    expect(lint(page)).toEqual([]);
  });

  it.each(['untitled.tsrx', 'tag.ts'])('reports %s', (page) => {
    expect(lint(page)).toEqual(['missing']);
  });
});
