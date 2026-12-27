import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { checkTypedFiles } from './check-typed-files.mjs';

const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true })));

/** A git repository holding these files, all tracked. */
function repository(files) {
  const root = mkdtempSync(join(tmpdir(), 'typed-files-'));
  roots.push(root);
  Object.entries(files).forEach(([file, content]) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(
      join(root, file),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  });
  execFileSync('git', ['-C', root, 'init', '-q']);
  execFileSync('git', ['-C', root, 'add', '-A']);
  return root;
}

const lib = {
  'libs/a/tsconfig.json': { include: ['src/**/*.ts'] },
  'libs/a/src/index.ts': 'export const a = 1;',
};
const unread = (root, exceptions = []) =>
  checkTypedFiles(root, exceptions).map((problem) => problem.split(':')[0]);
const specConfig = { include: ['e2e/**/*.ts'] };

describe('checkTypedFiles', () => {
  it('refuses a file outside every tsconfig', () => {
    const root = repository({ ...lib, 'libs/a/e2e/x.ts': 'export {};' });
    assert.deepEqual(unread(root), ['libs/a/e2e/x.ts']);
  });

  it('accepts a file a checked file imports', () => {
    const root = repository({
      ...lib,
      'libs/a/src/index.ts': "export * from '../e2e/x';",
      'libs/a/e2e/x.ts': 'export const x = 1;',
    });
    assert.deepEqual(unread(root), []);
  });

  it('refuses a file only an unrun tsconfig reads, even listed as an input', () => {
    const root = repository({
      ...lib,
      'libs/a/tsconfig.spec.json': specConfig,
      'libs/a/project.json': {
        targets: { t: { inputs: ['{projectRoot}/tsconfig.spec.json'] } },
      },
      'libs/a/e2e/x.ts': 'export {};',
    });
    assert.deepEqual(unread(root), ['libs/a/e2e/x.ts']);
  });

  it('does not count a target CI never runs', () => {
    const root = repository({
      ...lib,
      'libs/a/tsconfig.spec.json': specConfig,
      'libs/a/project.json': {
        targets: {
          'typecheck-architecture': {
            command: 'tsc -p libs/a/tsconfig.spec.json',
          },
        },
      },
      'libs/a/e2e/x.ts': 'export {};',
    });
    assert.deepEqual(unread(root), ['libs/a/e2e/x.ts']);
  });

  it('accepts it once a target runs that tsconfig', () => {
    const root = repository({
      ...lib,
      'libs/a/tsconfig.spec.json': specConfig,
      'libs/a/project.json': {
        targets: { t: { command: 'tsc -p libs/a/tsconfig.spec.json' } },
      },
      'libs/a/e2e/x.ts': 'export {};',
    });
    assert.deepEqual(unread(root), []);
  });

  it('honours an exception, and refuses a stale or unreasoned one', () => {
    const root = repository({ ...lib, 'libs/a/e2e/x.ts': 'export {};' });
    const files = /e2e\//;
    assert.deepEqual(checkTypedFiles(root, [{ files, reason: 'why' }]), []);
    assert.match(
      checkTypedFiles(root, [{ files, reason: ' ' }]).join(),
      /has no reason/,
    );
    assert.match(
      checkTypedFiles(root, [
        { files, reason: 'why' },
        { files: /gone\//, reason: 'why' },
      ]).join(),
      /stale/,
    );
  });
});
