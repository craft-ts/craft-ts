import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { referencedProjects } from './build-local-types.mjs';

const root = resolve(import.meta.dirname, '..');
const read = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

// The three apps whose `typecheck` reads the declarations of the libraries
// they reference.
const apps = ['demo', 'debug-session-dashboard', 'demo-stream'];

test('builds every project the app tsconfig references, and no other', () => {
  for (const app of apps) {
    const tsconfig = `apps/${app}/tsconfig.app.json`;
    const written = read(tsconfig).references.map(({ path }) =>
      resolve(root, `apps/${app}`, path),
    );
    const built = referencedProjects(tsconfig).map((path) =>
      resolve(root, path),
    );
    assert.equal(built.length, written.length, app);
    for (const reference of written) {
      assert.ok(
        built.some(
          (project) =>
            project === reference ||
            project === resolve(reference, 'tsconfig.json'),
        ),
        `${app}: ${reference} is referenced and not built`,
      );
    }
  }
});

test('no build-local-types target writes its own list of projects', () => {
  for (const app of apps) {
    const { command } = read(`apps/${app}/project.json`).targets[
      'build-local-types'
    ].options;
    assert.equal(
      command,
      `node tools/build-local-types.mjs apps/${app}/tsconfig.app.json --force`,
      app,
    );
  }
});

test('resolves a reference to a directory to the tsconfig it holds', () => {
  const projects = referencedProjects(
    'apps/debug-session-dashboard/tsconfig.app.json',
  );
  assert.ok(projects.includes('apps/log-server/tsconfig.json'));
  assert.ok(projects.includes('libs/ui/tsconfig.lib.json'));
});

test('refuses a tsconfig that references nothing', () => {
  assert.throws(
    () => referencedProjects('apps/demo/tsconfig.spec.json'),
    /references no project/,
  );
});
