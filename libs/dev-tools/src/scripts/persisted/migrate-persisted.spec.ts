import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  migratePersistedInText,
  runPersistedMigration,
} from './migrate-persisted';

const identity = `craftUnique({ storeName: 'app', key: 'k' })`;

function migrates(input: string, output: string) {
  const result = migratePersistedInText(input);
  expect(result.diagnostics).toEqual([]);
  expect(result.text).toBe(output);
  // Idempotent.
  expect(migratePersistedInText(result.text).changed).toBe(false);
}

function refuses(input: string, code: string) {
  const result = migratePersistedInText(input);
  expect(result.changed).toBe(false);
  expect(result.diagnostics.map((item) => item.code)).toContain(code);
}

describe('persisted migration', () => {
  it.each([
    ['state', `state('s', 0, `],
    ['mutation', `mutation('m', { method, loader }, `],
    ['asyncProcess', `asyncProcess('a', { method, loader }, `],
  ])('rewrites the call and the import on a %s', (primitive, call) => {
    migrates(
      `import { craftUnique, insertQueryCache, ${primitive} } from '@craft-ts/core';
export const make = () => ${call}insertQueryCache(${identity}));
`,
      `import { craftUnique, insertPersisted, ${primitive} } from '@craft-ts/core';
export const make = () => ${call}insertPersisted(${identity}));
`,
    );
  });

  it('leaves a query alone', () => {
    const input = `import { insertQueryCache, query } from '@craft-ts/core';
query('q', config, insertQueryCache(${identity}));
query('r', config, insertQueryCache({ staleTime: 1 }));
`;
    const result = migratePersistedInText(input);
    expect(result).toMatchObject({ changed: false, diagnostics: [] });
  });

  it('keeps insertQueryCache imported while a query of the file uses it', () => {
    migrates(
      `import {
  insertQueryCache,
  query,
  state,
} from '@craft-ts/core';
query('q', config, insertQueryCache(${identity}));
state('s', 0, insertQueryCache(${identity}));
`,
      `import {
  insertQueryCache,
  insertPersisted,
  query,
  state,
} from '@craft-ts/core';
query('q', config, insertQueryCache(${identity}));
state('s', 0, insertPersisted(${identity}));
`,
    );
  });

  it('follows the pipes, the hand-written insertions and the constants', () => {
    migrates(
      `import { craftPipe, insertQueryCache, insertStatePipe, state } from '@craft-ts/core';
const id = ${identity};
state('a', 0, insertStatePipe(insertQueryCache(id), other));
state('b', 0, function* (context) {
  yield* craftPipe(context, insertQueryCache(id), other);
});
const cache = insertQueryCache(id);
state('c', 0, cache);
`,
      `import { craftPipe, insertPersisted, insertStatePipe, state } from '@craft-ts/core';
const id = ${identity};
state('a', 0, insertStatePipe(insertPersisted(id), other));
state('b', 0, function* (context) {
  yield* craftPipe(context, insertPersisted(id), other);
});
const cache = insertPersisted(id);
state('c', 0, cache);
`,
    );
  });

  it('follows an identity helper', () => {
    migrates(
      `import { craftUnique, insertQueryCache, state } from '@craft-ts/core';
const identity = (key: string) => craftUnique({ storeName: 'app', key });
state('s', 0, insertQueryCache(identity('s')));
`,
      `import { craftUnique, insertPersisted, state } from '@craft-ts/core';
const identity = (key: string) => craftUnique({ storeName: 'app', key });
state('s', 0, insertPersisted(identity('s')));
`,
    );
  });

  it('keeps an alias when every use of it migrates', () => {
    migrates(
      `import { insertQueryCache as persist, state as cell } from '@craft-ts/core';
cell('s', 0, persist(${identity}));
`,
      `import { insertPersisted as persist, state as cell } from '@craft-ts/core';
cell('s', 0, persist(${identity}));
`,
    );
  });

  it('adds insertPersisted when an alias also serves a query', () => {
    migrates(
      `import { insertQueryCache as cache, query, state } from '@craft-ts/core';
query('q', config, cache(${identity}));
state('s', 0, cache(${identity}));
`,
      `import { insertQueryCache as cache, insertPersisted, query, state } from '@craft-ts/core';
query('q', config, cache(${identity}));
state('s', 0, insertPersisted(${identity}));
`,
    );
  });

  it('reuses an existing insertPersisted import', () => {
    migrates(
      `import { insertPersisted, insertQueryCache, state } from '@craft-ts/core';
state('s', 0, insertQueryCache(${identity}));
`,
      `import { insertPersisted, state } from '@craft-ts/core';
state('s', 0, insertPersisted(${identity}));
`,
    );
  });

  it('rewrites a namespace import', () => {
    migrates(
      `import * as craft from '@craft-ts/core';
craft.state('s', 0, craft.insertQueryCache(${identity}));
`,
      `import * as craft from '@craft-ts/core';
craft.state('s', 0, craft.insertPersisted(${identity}));
`,
    );
  });

  const header = `import { insertQueryCache, query, state, asyncProcess } from '@craft-ts/core';\n`;

  it('reports an insertion shared by a query and a state', () => {
    refuses(
      `${header}const cache = insertQueryCache(${identity});
query('q', config, cache);
state('s', 0, cache);
`,
      'PERSISTED_MANUAL',
    );
  });

  it('reports an exported insertion and one whose primitive is unknown', () => {
    refuses(
      `${header}export const cache = insertQueryCache(${identity});
state('s', 0, cache);
`,
      'PERSISTED_MANUAL',
    );
    refuses(
      `${header}someHelper(insertQueryCache(${identity}));\n`,
      'PERSISTED_MANUAL',
    );
  });

  it('reports a memory-only cache', () => {
    refuses(
      `${header}asyncProcess('a', { params, loader }, insertQueryCache({ staleTime: 1 }));\n`,
      'PERSISTED_MEMORY_ONLY',
    );
    refuses(
      `${header}state('s', 0, insertQueryCache());\n`,
      'PERSISTED_MEMORY_ONLY',
    );
  });

  it('reports a value use, a re-export and a local barrel', () => {
    refuses(`${header}const make = insertQueryCache;\n`, 'PERSISTED_MANUAL');
    refuses(
      `export { insertQueryCache } from '@craft-ts/core';\n`,
      'PERSISTED_MANUAL',
    );
    refuses(
      `import { insertQueryCache } from './craft';\n`,
      'PERSISTED_MANUAL',
    );
  });

  it('does not take a name that is already used', () => {
    refuses(
      `${header}const insertPersisted = 1;
state('s', 0, insertQueryCache(${identity}));
`,
      'PERSISTED_MANUAL',
    );
  });

  it('rewrites and reports an option insertPersisted refuses', () => {
    const result = migratePersistedInText(
      `${header}state('s', 0, insertQueryCache(${identity}, { staleTime: 1 }));
asyncProcess('a', { params, loader }, insertQueryCache(${identity}, { staleTime: 1 }));
`,
    );
    expect(result.migrated).toBe(2);
    expect(result.diagnostics).toMatchObject([
      { code: 'PERSISTED_OPTION', line: 2 },
    ]);
  });
});

describe('runPersistedMigration', () => {
  let root: string | undefined;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('writes only with --write, and resolves an imported identity', async () => {
    root = await mkdtemp(join(tmpdir(), 'craft-persisted-'));
    await writeFile(
      join(root, 'identity.ts'),
      `import { craftUnique } from '@craft-ts/core';\nexport const id = ${identity};\n`,
    );
    const file = join(root, 'draft.ts');
    const input = `import { insertQueryCache, state } from '@craft-ts/core';
import { id } from './identity';
state('s', 0, insertQueryCache(id));
`;
    await writeFile(file, input);
    const log = () => undefined;

    const dry = await runPersistedMigration({
      rootDir: root,
      check: true,
      log,
    });
    expect(dry).toMatchObject({ migratedCalls: 1, exitCode: 1 });
    expect(await readFile(file, 'utf8')).toBe(input);

    await runPersistedMigration({ rootDir: root, write: true, log });
    expect(await readFile(file, 'utf8')).toContain(
      "state('s', 0, insertPersisted(id));",
    );
  });
});
