import {
  chmod,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  listAngularProjects,
  listRouteCollections,
  runRouteAdd,
  runRouteSplit,
} from './route-command';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('craft route commands', () => {
  it('detects Angular application projects from the workspace root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-route-projects-'));
    temporaryDirectories.push(root);
    await write(root, 'apps/customer/tsconfig.app.json', '{}');
    await write(root, 'projects/admin/tsconfig.app.json', '{}');

    expect(listAngularProjects(root)).toEqual([
      'apps/customer',
      'projects/admin',
    ]);
  });

  it('does not take the vendored references of a generated app for projects', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-route-references-'));
    temporaryDirectories.push(root);
    await write(root, 'tsconfig.app.json', '{}');
    await write(root, '.references/craft-ts/apps/demo/tsconfig.app.json', '{}');

    expect(listAngularProjects(root)).toEqual(['']);
  });

  it('discovers every craftRoutes parent in the selected Angular project', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-route-parents-'));
    temporaryDirectories.push(root);
    await write(
      root,
      'apps/demo/tsconfig.app.json',
      JSON.stringify({
        compilerOptions: {
          module: 'preserve',
          moduleResolution: 'bundler',
          target: 'ES2022',
        },
        include: ['src/**/*.ts'],
      }),
    );
    await write(root, 'apps/demo/src/app/app.routes.ts', rootRoutes());
    await write(
      root,
      'apps/demo/src/app/users/users.routes.ts',
      "import { craftRoutes } from '@craft-ts/core';\nexport const { usersRoutes } = craftRoutes('users', []);\n",
    );

    expect(listRouteCollections(root, 'apps/demo')).toEqual([
      {
        collectionName: 'app',
        filePath: join(root, 'apps/demo/src/app/app.routes.ts'),
        routesName: 'appRoutes',
      },
      {
        collectionName: 'users',
        filePath: join(root, 'apps/demo/src/app/users/users.routes.ts'),
        routesName: 'usersRoutes',
      },
    ]);
  });

  it('auto-selects the only Angular app instead of scanning the whole workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 'craft-route-workspace-'));
    temporaryDirectories.push(root);
    await write(
      root,
      'apps/demo/tsconfig.app.json',
      JSON.stringify({
        compilerOptions: {
          module: 'preserve',
          moduleResolution: 'bundler',
          target: 'ES2022',
        },
        include: ['src/**/*.ts'],
      }),
    );
    await write(
      root,
      'apps/demo/src/app/app.routes.ts',
      rootRoutes().trimStart(),
    );
    await write(
      root,
      'apps/demo/src/app/users/user-detail.ts',
      component('UserDetailComponent').trimStart(),
    );
    await write(
      root,
      'libs/unrelated/src/routes.ts',
      "const nested = () => craftRoutes('unrelated', []);",
    );

    const result = await runRouteAdd({
      rootDir: root,
      path: '/users/:userId',
      component: 'apps/demo/src/app/users/user-detail.ts#UserDetailComponent',
      yes: true,
      validate: false,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    expect(
      await readFile(
        join(root, 'apps/demo/src/app/users/users.routes.ts'),
        'utf8',
      ),
    ).toContain("craftRoute(':userId'");
  });

  it('adds an existing component through a lazy feature with full bookkeeping', async () => {
    const root = await fixture({
      'src/app/app.routes.ts': rootRoutes(),
      'src/app/users/user-detail.ts': component('UserDetailComponent'),
    });

    const result = await runRouteAdd({
      rootDir: root,
      path: '/users/:userId',
      component: 'src/app/users/user-detail.ts#UserDetailComponent',
      yes: true,
      validate: false,
    });

    expect(result.exitCode).toBe(0);
    const parent = await readFile(join(root, 'src/app/app.routes.ts'), 'utf8');
    const feature = await readFile(
      join(root, 'src/app/users/users.routes.ts'),
      'utf8',
    );
    expect(parent).toContain("path: 'users'");
    expect(parent).toContain("withRetry(import('./users/users.routes'))");
    expect(parent).toContain('assertChildRouteMounts(appRoutes)');
    expect(feature).toContain("craftRoute(':userId'");
    expect(feature).toContain('loadCraftComponent');
    expect(feature).toContain("withRetry(import('./user-detail'))");
    expect(feature).toContain('({ withRetry }: CraftRouteLazyLoadHelpers)');
    expect(feature).toContain("withParent<ParentRoutes<'users'>>()");
    // The feature inherits the context its parent declares.
    expect(feature).toContain('ValidateCascadeRoutesFile<never, Router');
  });

  it('is a no-op when the exact same route is added twice', async () => {
    const root = await fixture({
      'src/app/app.routes.ts': rootRoutes(),
      'src/app/users/user-detail.ts': component('UserDetailComponent'),
    });
    const options = {
      rootDir: root,
      path: '/users/:userId',
      component: 'src/app/users/user-detail.ts#UserDetailComponent',
      yes: true,
      validate: false,
    } as const;
    await runRouteAdd(options);
    const second = await runRouteAdd(options);
    expect(second.exitCode).toBe(0);
    expect(second.changedFiles).toEqual([]);
  });

  it('keeps redirects in the selected collection and supports dry-run', async () => {
    const root = await fixture({ 'src/app/app.routes.ts': rootRoutes() });
    const dryRun = await runRouteAdd({
      rootDir: root,
      path: '/legacy',
      parent: 'src/app/app.routes.ts#appRoutes',
      redirectTo: '/home',
      dryRun: true,
      yes: true,
      validate: false,
    });
    expect(dryRun.plan?.files).toContain(join(root, 'src/app/app.routes.ts'));
    expect(
      await readFile(join(root, 'src/app/app.routes.ts'), 'utf8'),
    ).not.toContain('redirectTo');

    await runRouteAdd({
      rootDir: root,
      path: '/legacy',
      parent: 'src/app/app.routes.ts#appRoutes',
      redirectTo: '/home',
      yes: true,
      validate: false,
    });
    expect(
      await readFile(join(root, 'src/app/app.routes.ts'), 'utf8'),
    ).toContain("redirectTo: '/home'");
  });

  it('does not create a lazy feature solely for a static redirect', async () => {
    const root = await fixture({ 'src/app/app.routes.ts': rootRoutes() });
    const result = await runRouteAdd({
      rootDir: root,
      path: '/legacy-users',
      redirectTo: '/users',
      yes: true,
      validate: false,
      log: () => undefined,
    });

    expect(result.changedFiles).toEqual([join(root, 'src/app/app.routes.ts')]);
    expect(
      await readFile(join(root, 'src/app/app.routes.ts'), 'utf8'),
    ).toContain("path: 'legacy-users'");
    await expect(
      readFile(
        join(root, 'src/app/legacy-users/legacy-users.routes.ts'),
        'utf8',
      ),
    ).rejects.toThrow();
  });

  it('splits statically analyzable routes, preserves order, and rebases imports', async () => {
    const root = await fixture({
      'src/app/page.ts': component('PageComponent'),
      'src/app/user-consumer.ts': `
        import { AppIdParams } from './app.routes';
        export const readUser = () => AppIdParams();
      `,
      'src/app/app.routes.ts': `
        import { assertExhaustiveRouteExceptions, craftRoute, craftRoutes, type CanRun, type ValidateCascadeRoutesFile } from '@craft-ts/core';
        import { loadCraftComponent } from '@craft-ts/component';
        import type { Router } from '@angular/router';
        export const { appRoutes, AppIdParams } = craftRoutes('app', [
          craftRoute('home', { ...loadCraftComponent(({ withRetry }) => withRetry(import('./page')).then(m => m.PageComponent)) }),
          craftRoute('users', { ...loadCraftComponent(({ withRetry }) => withRetry(import('./page')).then(m => m.PageComponent)) }),
          craftRoute('users/:id', { ...loadCraftComponent(({ withRetry }) => withRetry(import('./page')).then(m => m.PageComponent)) }),
          craftRoute('about', { ...loadCraftComponent(({ withRetry }) => withRetry(import('./page')).then(m => m.PageComponent)) }),
        ]);
        assertExhaustiveRouteExceptions(appRoutes);
        type _CheckAppDI = ValidateCascadeRoutesFile<never, Router, typeof appRoutes>;
        type _CanRunApp = CanRun<_CheckAppDI>;
      `,
    });

    const result = await runRouteSplit({
      rootDir: root,
      parent: 'src/app/app.routes.ts#appRoutes',
      prefix: 'users',
      target: 'src/app/users/users.routes.ts',
      yes: true,
      validate: false,
    });
    expect(result.exitCode).toBe(0);
    const parent = await readFile(join(root, 'src/app/app.routes.ts'), 'utf8');
    const child = await readFile(
      join(root, 'src/app/users/users.routes.ts'),
      'utf8',
    );
    const consumer = await readFile(
      join(root, 'src/app/user-consumer.ts'),
      'utf8',
    );
    expect(parent.indexOf("craftRoute('home'")).toBeLessThan(
      parent.indexOf("path: 'users'"),
    );
    expect(parent.indexOf("path: 'users'")).toBeLessThan(
      parent.indexOf("craftRoute('about'"),
    );
    expect(child).toContain("craftRoute(''");
    expect(child).toContain("craftRoute(':id'");
    expect(child).toContain("import('../page')");
    expect(child).toContain('loadCraftComponent');
    expect(child).toContain('UsersIdParams');
    expect(parent).not.toContain('AppIdParams');
    expect(consumer).toContain(
      "import { UsersIdParams as AppIdParams } from './users/users.routes';",
    );
  });

  it('diagnoses a split that captures a local declaration without mutating files', async () => {
    const source = `
      import { craftRoute, craftRoutes } from '@craft-ts/core';
      const localGuard = function* () {};
      export const { appRoutes } = craftRoutes('app', [
        craftRoute('users', { canActivate: localGuard }),
      ]);
    `;
    const root = await fixture({ 'src/app/app.routes.ts': source });
    const result = await runRouteSplit({
      rootDir: root,
      parent: 'src/app/app.routes.ts#appRoutes',
      prefix: 'users',
      target: 'src/app/users/users.routes.ts',
      yes: true,
      validate: false,
    });
    expect(result.exitCode).toBe(1);
    expect(result.diagnostics[0]?.code).toBe('LOCAL_DEPENDENCY');
    expect(await readFile(join(root, 'src/app/app.routes.ts'), 'utf8')).toBe(
      source.trimStart(),
    );
  });

  it('restores the files and recommends a lazy split when validation reports TS2589', async () => {
    const root = await fixture({ 'src/app/app.routes.ts': rootRoutes() });
    const tsc = join(root, 'node_modules/.bin/tsc');
    await mkdir(dirname(tsc), { recursive: true });
    await writeFile(
      tsc,
      '#!/bin/sh\necho "app.routes.ts(1,1): error TS2589: Type instantiation is excessively deep" >&2\nexit 1\n',
      'utf8',
    );
    await chmod(tsc, 0o755);

    const result = await runRouteAdd({
      rootDir: root,
      path: '/legacy',
      parent: 'src/app/app.routes.ts#appRoutes',
      redirectTo: '/home',
      yes: true,
    });

    expect(result.exitCode).toBe(1);
    expect(result.diagnostics[0]?.message).toContain('Keep the DI check');
    expect(result.diagnostics[0]?.message).toContain('--feature-file');
    // The rerun it recommends needs the files as they were.
    expect(
      await readFile(join(root, 'src/app/app.routes.ts'), 'utf8'),
    ).not.toContain('redirectTo');
  });

  it('writes no Angular code', async () => {
    const root = await fixture({
      'src/app/app.routes.ts': craftRootRoutes(),
      'src/app/users/user-detail.ts': component('UserDetailComponent'),
    });
    const options = { rootDir: root, yes: true, validate: false } as const;

    await runRouteAdd({
      ...options,
      path: '/users/:userId',
      component: 'src/app/users/user-detail.ts#UserDetailComponent',
    });
    await runRouteAdd({
      ...options,
      path: '/legacy',
      parent: 'src/app/app.routes.ts#appRoutes',
      redirectTo: '/users',
    });
    await runRouteSplit({
      ...options,
      parent: 'src/app/app.routes.ts#appRoutes',
      prefix: 'legacy',
      target: 'src/app/legacy/legacy.routes.ts',
    });

    for (const file of [
      'src/app/app.routes.ts',
      'src/app/users/users.routes.ts',
      'src/app/legacy/legacy.routes.ts',
    ]) {
      const source = await readFile(join(root, file), 'utf8');
      expect(source, file).not.toContain('@angular');
      expect(source, file).toMatch(
        /ValidateCascadeRoutesFile<\s*'CraftRouter' \| 'CraftActivatedRoute',\s*never,/,
      );
    }
  });

  it('lists the added paths when the registry writes them out', async () => {
    const root = await fixture({
      'src/app/app.routes.ts': listedRootRoutes(),
      'src/app/users/user-detail.ts': component('UserDetailComponent'),
      'src/app/about.ts': component('About'),
    });
    const add = (path: string, component: string, parent?: string) =>
      runRouteAdd({
        rootDir: root,
        path,
        component,
        parent,
        yes: true,
        validate: false,
        log: () => undefined,
      });

    await add('/about', 'src/app/about.ts#About');
    // A new feature: its mount and its page.
    await add(
      '/users/:userId',
      'src/app/users/user-detail.ts#UserDetailComponent',
    );
    // A path given relative to a mounted collection, in another file.
    const nested = await add(
      '/settings',
      'src/app/about.ts#About',
      'src/app/users/users.routes.ts#usersRoutes',
    );

    expect(nested.changedFiles).toContain(join(root, 'src/app/app.routes.ts'));
    // Three commands later the list is still one member per line.
    expect(
      await readFile(join(root, 'src/app/app.routes.ts'), 'utf8'),
    ).not.toMatch(/type AppRoutePath =[^;]*\n[ \t]*\n/);
    // New members go above the line that ends the union.
    expect(await listedPaths(root)).toEqual([
      'about',
      'users',
      'users/:userId',
      'users/settings',
      '',
    ]);
  });

  it('lists the mount path a split introduces', async () => {
    const root = await fixture({
      'src/app/app.routes.ts': listedRootRoutes(
        "craftRoute('users/:id', {}),",
        "'users/:id'",
      ),
    });

    const result = await runRouteSplit({
      rootDir: root,
      parent: 'src/app/app.routes.ts#appRoutes',
      prefix: 'users',
      target: 'src/app/users/users.routes.ts',
      yes: true,
      validate: false,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    expect(await listedPaths(root)).toEqual(['', 'users', 'users/:id']);
  });

  const YIELD_HEADER =
    '/* oxlint-disable require-yield -- Synchronous outcomes. */';
  const synchronousHandlers = `{}, {
        Missing: craftExceptionHandler(function* ({ globalError }) {
          return globalError();
        }),
      }`;

  async function splitTeam(source: string) {
    const root = await fixture({
      'src/app/app.routes.ts': source,
      'src/app/archive.routes.ts': `export const archiveRoutes = [];`,
    });
    const result = await runRouteSplit({
      rootDir: root,
      parent: 'src/app/app.routes.ts#appRoutes',
      prefix: 'team',
      target: 'src/app/team/team.routes.ts',
      yes: true,
      validate: false,
      log: () => undefined,
    });
    expect(result.exitCode).toBe(0);
    return {
      root,
      target: await readFile(join(root, 'src/app/team/team.routes.ts'), 'utf8'),
      parent: await readFile(join(root, 'src/app/app.routes.ts'), 'utf8'),
    };
  }

  it('copies the yield header of the parent beside a moved synchronous handler', async () => {
    // The first import only serves the moved route: dropping it keeps the header.
    const { target, parent, root } = await splitTeam(`${YIELD_HEADER}
import { craftExceptionHandler } from '@craft-ts/core';
${listedRootRoutes(
  `craftRoute('team', ${synchronousHandlers}),
      craftRoute('team/archive', { loadChildren: () => import('./archive.routes').then((m) => m.archiveRoutes) }),`,
  "'team'\n      | 'team/archive'",
)}`);

    expect(target.startsWith(`${YIELD_HEADER}\n`)).toBe(true);
    expect(target.match(/(oxlint|eslint)-disable/g)).toHaveLength(1);
    expect(target).not.toContain('yield* []');
    expect(parent.startsWith(`${YIELD_HEADER}\n`)).toBe(true);
    expect(target).toContain('assertChildRouteMounts(teamRoutes);');
    expect(parent).toContain('assertChildRouteMounts(appRoutes);');
    expect(await listedPaths(root)).toEqual(['', 'team', 'team/archive']);
  });

  it('adds no header when no moved generator needs one', async () => {
    const { target } = await splitTeam(`${YIELD_HEADER}
${listedRootRoutes(
  `craftRoute('team', {}, {
        Denied: craftExceptionHandler(function* () {}),
        Late: craftExceptionHandler(function* () {
          yield 1;
        }),
      }),`,
  "'team'",
)}`);

    expect(target).not.toContain('-disable');
  });

  it('adds no header the parent does not have', async () => {
    const { target } = await splitTeam(
      listedRootRoutes(`craftRoute('team', ${synchronousHandlers}),`, "'team'"),
    );

    expect(target).not.toContain('-disable');
    expect(target).not.toContain('yield* []');
  });

  it('drops from the parent the imports only the moved routes used', async () => {
    const root = await fixture({
      'src/app/app.routes.ts': `
        import { assertExhaustiveRouteExceptions, craftRoute, craftRoutes, type CraftRouteLazyLoadHelpers, type CraftRouteDefinition } from '@craft-ts/core';
        type Kept = CraftRouteDefinition;
        export const { appRoutes } = craftRoutes('app', [
          craftRoute('', {}),
          craftRoute('team', { data: ({ withRetry }: CraftRouteLazyLoadHelpers) => withRetry }),
        ]);
        assertExhaustiveRouteExceptions(appRoutes);
      `,
    });

    const result = await runRouteSplit({
      rootDir: root,
      parent: 'src/app/app.routes.ts#appRoutes',
      prefix: 'team',
      target: 'src/app/team/team.routes.ts',
      yes: true,
      validate: false,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    const parent = await readFile(join(root, 'src/app/app.routes.ts'), 'utf8');
    expect(parent).not.toContain('CraftRouteLazyLoadHelpers');
    expect(parent).toContain('type CraftRouteDefinition');
    expect(
      await readFile(join(root, 'src/app/team/team.routes.ts'), 'utf8'),
    ).toContain('CraftRouteLazyLoadHelpers');
  });

  it('does not import twice a name another import of the module provides', async () => {
    const { parent } = await splitTeam(`
      import { craftExceptionHandler } from '@craft-ts/core';
      ${listedRootRoutes("craftRoute('team', {}),", "'team'")}`);

    expect(
      parent.match(
        /assertExhaustiveRouteExceptions,|assertExhaustiveRouteExceptions }|assertExhaustiveRouteExceptions, /g,
      ),
    ).toHaveLength(1);
  });

  it('leaves a registry inferred from the routes as it is', async () => {
    const registry = `declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    App: typeof appRoutes.META_PATHS;
  }
}`;
    const root = await fixture({
      'src/app/app.routes.ts': `${craftRootRoutes()}\n${registry}\n`,
      'src/app/about.ts': component('About'),
    });

    const result = await runRouteAdd({
      rootDir: root,
      path: '/about',
      component: 'src/app/about.ts#About',
      parent: 'src/app/app.routes.ts#appRoutes',
      yes: true,
      validate: false,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    const routes = await readFile(join(root, 'src/app/app.routes.ts'), 'utf8');
    // The command reindents the file; what matters is the registered type.
    expect(routes).toContain('App: typeof appRoutes.META_PATHS;');
    expect(routes).not.toContain('RoutePath =');
  });

  it('puts every file back when the change does not type-check', async () => {
    const root = await fixture({
      'src/app/app.routes.ts': craftRootRoutes(),
      'src/app/users/user-detail.ts': component('UserDetailComponent'),
    });
    await write(root, 'node_modules/.bin/tsc', '#!/bin/sh\nexit 1\n');
    await chmod(join(root, 'node_modules/.bin/tsc'), 0o755);
    const before = await readFile(join(root, 'src/app/app.routes.ts'), 'utf8');

    const result = await runRouteAdd({
      rootDir: root,
      path: '/users/:userId',
      component: 'src/app/users/user-detail.ts#UserDetailComponent',
      yes: true,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(1);
    expect(result.changedFiles).toEqual([]);
    expect(result.diagnostics[0]?.message).toContain('No file was changed.');
    expect(await readFile(join(root, 'src/app/app.routes.ts'), 'utf8')).toBe(
      before,
    );
    expect(existsSync(join(root, 'src/app/users/users.routes.ts'))).toBe(false);
  });
});

describe('craft route add keeps the file as its author wrote it', () => {
  const add = (root: string, path: string, redirectTo?: string) =>
    runRouteAdd({
      rootDir: root,
      path,
      ...(redirectTo
        ? { redirectTo }
        : { component: 'src/app/users/user-detail.ts#UserDetail' }),
      yes: true,
      validate: false,
      log: () => undefined,
    });

  // Tabs, double quotes, comments, two routes on the same line.
  const styled = [
    '// The routes of the app.',
    'import { assertExhaustiveRouteExceptions, craftRoute, craftRoutes } from "@craft-ts/core";',
    '',
    'export const { appRoutes } = craftRoutes("app", [',
    '\t// The landing page.',
    '\tcraftRoute("",    {}), // kept as is',
    '\t{ path: "a" }, { path: "b" },',
    ']);',
    '',
    'assertExhaustiveRouteExceptions(appRoutes);',
    'type AppRoutePath =',
    '\t| "" // root',
    '\t| "a"',
    '\t| "b";',
    'type AppRouteRegistry = CraftRouteRegistry<AppRoutePath>;',
    'declare module "@craft-ts/core" {',
    '\tinterface CraftRouterRoutesRegistry {',
    '\t\tApp: AppRouteRegistry;',
    '\t}',
    '}',
    '',
  ].join('\n');

  const styledRoot = (routes = styled) =>
    fixture({
      'src/app/app.routes.ts': routes,
      'src/app/users/user-detail.ts': component('UserDetail'),
    });
  const read = (root: string) =>
    readFile(join(root, 'src/app/app.routes.ts'), 'utf8');

  it('changes no existing line when it mounts a new feature', async () => {
    const root = await styledRoot();

    const result = await add(root, '/users/:userId');

    expect(result.exitCode).toBe(0);
    const after = await read(root);
    expect(addedLines(styled, after)).toEqual([
      '\t{ path: "users", loadChildren: ({ withRetry }) => withRetry(import("./users/users.routes")).then((m) => m.usersRoutes) },',
      '\t| "users"',
      '\t| "users/:userId"',
      '',
      'assertChildRouteMounts(appRoutes);',
      '',
      "type _CheckAppDI = ValidateCascadeRoutesFile<'CraftRouter' | 'CraftActivatedRoute', never, typeof appRoutes>;",
      'type _CanRunApp = CanRun<_CheckAppDI>;',
    ]);
    // The one line that gains the names it now imports.
    expect(after).toContain(
      'import { assertExhaustiveRouteExceptions, craftRoute, craftRoutes, assertChildRouteMounts, type ValidateCascadeRoutesFile, type CanRun } from "@craft-ts/core";',
    );
  });

  it('adds only the new lines of a redirect', async () => {
    const routes =
      styled.replace(
        'craftRoutes } from',
        'craftRoutes, type CanRun, type ValidateCascadeRoutesFile } from',
      ) +
      'type _CheckAppDI = ValidateCascadeRoutesFile<never, never, typeof appRoutes>;\n';
    const root = await styledRoot(routes);

    await add(root, '/old', '/a');

    expect(addedLines(routes, await read(root))).toEqual([
      '\t{ path: "old", redirectTo: "/a", pathMatch: "full" },',
      '\t| "old"',
    ]);
  });

  it('writes the component route with the indentation of the file', async () => {
    const root = await styledRoot();

    await add(root, '/detail', undefined);
    await runRouteAdd({
      rootDir: root,
      path: '/inline',
      parent: 'src/app/app.routes.ts#appRoutes',
      component: 'src/app/users/user-detail.ts#UserDetail',
      yes: true,
      validate: false,
      log: () => undefined,
    });

    expect(await read(root)).toContain(
      [
        '\t{ path: "a" }, { path: "b" },',
        '\t{ path: "detail", loadChildren: ({ withRetry }) => withRetry(import("./detail/detail.routes")).then((m) => m.detailRoutes) },',
        '\tcraftRoute("inline", {',
        '\t\t...loadCraftComponent(({ withRetry }: CraftRouteLazyLoadHelpers) => withRetry(import("./users/user-detail")).then((m) => m.UserDetail)),',
        '\t}),',
        ']);',
      ].join('\n'),
    );
  });

  it.each([
    ['[\n  { path: "a" } // a\n]', '[\n  { path: "a" }, // a\n  NEW\n]'],
    ['[\n  { path: "a" }]', '[\n  { path: "a" },\n  NEW]'],
    ['[{ path: "a" }]', '[{ path: "a" }, NEW]'],
    ['[{ path: "a" },]', '[{ path: "a" }, NEW,]'],
    ['[]', '[\n  NEW,\n]'],
    ['[\n  // none yet\n]', '[\n  // none yet\n  NEW,\n]'],
  ])('appends to %j without moving anything', async (before, expected) => {
    const route = '{ path: "new", redirectTo: "/a", pathMatch: "full" }';
    const crlf = (text: string) => text.replaceAll('\n', '\r\n');
    const root = await styledRoot(
      crlf(
        `import { craftRoutes } from "@craft-ts/core";\nexport const { appRoutes } = craftRoutes("app", ${before});\n`,
      ),
    );

    await add(root, '/new', '/a');

    expect(await read(root)).toContain(
      crlf(`craftRoutes("app", ${expected.replace('NEW', route)});`),
    );
  });
});

describe('craft route add and a catch-all route', () => {
  const routes = `import { assertExhaustiveRouteExceptions, craftRoute, craftRoutes } from '@craft-ts/core';

export const { appRoutes } = craftRoutes('app', [
  craftRoute('', {}),
  // Any other address. Keep it last.
  craftRoute('**', {}),
]);

assertExhaustiveRouteExceptions(appRoutes);
`;

  it.each([
    { path: '/users/:userId', added: "{ path: 'users'," },
    { path: '/detail', added: "{ path: 'detail'," },
    { path: '/old', redirectTo: '/', added: "{ path: 'old', redirectTo" },
  ])('adds $path before it', async ({ path, redirectTo, added }) => {
    const root = await fixture({
      'src/app/app.routes.ts': routes,
      'src/app/users/user-detail.ts': component('UserDetail'),
    });

    const result = await runRouteAdd({
      rootDir: root,
      path,
      ...(redirectTo
        ? { redirectTo }
        : { component: 'src/app/users/user-detail.ts#UserDetail' }),
      yes: true,
      validate: false,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(0);
    const after = await readFile(join(root, 'src/app/app.routes.ts'), 'utf8');
    expect(after).toContain(`  craftRoute('', {}),\n  ${added}`);
    expect(after).toContain(
      "\n  // Any other address. Keep it last.\n  craftRoute('**', {}),\n]);",
    );
  });

  it.each([
    ["[{ path: '**' }]", "[NEW, { path: '**' }]"],
    [
      "[\n  { path: 'a' }, { path: '**' },\n]",
      "[\n  { path: 'a' }, NEW, { path: '**' },\n]",
    ],
    [
      "[\n  { path: 'a' }, // a\n  { path: '**' }\n]",
      "[\n  { path: 'a' }, // a\n  NEW,\n  { path: '**' }\n]",
    ],
  ])('inserts before the catch-all of %j', async (before, expected) => {
    const root = await fixture({
      'src/app/app.routes.ts': `import { craftRoutes } from '@craft-ts/core';\nexport const { appRoutes } = craftRoutes('app', ${before});\n`,
    });

    await runRouteAdd({
      rootDir: root,
      path: '/new',
      redirectTo: '/a',
      yes: true,
      validate: false,
      log: () => undefined,
    });

    expect(
      await readFile(join(root, 'src/app/app.routes.ts'), 'utf8'),
    ).toContain(
      `craftRoutes('app', ${expected.replace('NEW', "{ path: 'new', redirectTo: '/a', pathMatch: 'full' }")});`,
    );
  });
});

/** The lines of `after` that are not the ones of `before`, in their order. */
function addedLines(before: string, after: string): string[] {
  const kept = before.split('\n').slice(0, -1);
  const added: string[] = [];
  let next = 0;
  for (const line of after.split('\n').slice(0, -1)) {
    if (line === kept[next]) next += 1;
    // The import line is the one that may gain names.
    else if (
      line.startsWith('import {') &&
      kept[next]?.startsWith('import {')
    ) {
      next += 1;
    } else added.push(line);
  }
  expect(kept.slice(next)).toEqual([]);
  return added;
}

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'craft-route-command-'));
  temporaryDirectories.push(root);
  await write(
    root,
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        experimentalDecorators: true,
        module: 'preserve',
        moduleResolution: 'bundler',
        strict: true,
        target: 'ES2022',
      },
      include: ['src/**/*.ts'],
    }),
  );
  await write(
    root,
    'src/craft.d.ts',
    `
    declare module '@craft-ts/core' {
      export declare function craftRoutes(...args: any[]): any;
      export declare function craftRoute(...args: any[]): any;
      export declare function assertExhaustiveRouteExceptions(...args: any[]): void;
      export declare function assertChildRouteMounts(...args: any[]): void;
      export type CanRun<T> = T;
      export type ParentRoutes<T> = T;
      export type ValidateCascadeRoutesFile<A, B, C> = true;
    }
    declare module '@angular/router' { export class Router {} }
    declare module '@angular/core' {
      export declare function Component(metadata: unknown): ClassDecorator;
    }
  `,
  );
  for (const [filePath, source] of Object.entries(files)) {
    await write(root, filePath, source.trimStart());
  }
  return root;
}

async function write(
  root: string,
  path: string,
  source: string,
): Promise<void> {
  const filePath = join(root, path);
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, source, 'utf8');
}

function rootRoutes(): string {
  return `
    import { assertExhaustiveRouteExceptions, craftRoutes, type CanRun, type ValidateCascadeRoutesFile } from '@craft-ts/core';
    import type { Router } from '@angular/router';
    export const { appRoutes } = craftRoutes('app', []);
    assertExhaustiveRouteExceptions(appRoutes);
    type _CheckAppDI = ValidateCascadeRoutesFile<never, Router, typeof appRoutes>;
    type _CanRunApp = CanRun<_CheckAppDI>;
  `;
}

function craftRootRoutes(): string {
  return `
    import { assertExhaustiveRouteExceptions, craftRoutes } from '@craft-ts/core';
    export const { appRoutes } = craftRoutes('app', []);
    assertExhaustiveRouteExceptions(appRoutes);
  `;
}

function listedRootRoutes(route = '', listed?: string): string {
  return `
    import { assertExhaustiveRouteExceptions, craftRoute, craftRoutes } from '@craft-ts/core';
    export const { appRoutes } = craftRoutes('app', [
      craftRoute('', {}),
      ${route}
    ]);
    assertExhaustiveRouteExceptions(appRoutes);
    type AppRoutePath =
      | ''${listed ? `\n      | ${listed}` : ''};
    type AppRouteRegistry = CraftRouteRegistry<AppRoutePath>;
    declare module '@craft-ts/core' {
      interface CraftRouterRoutesRegistry {
        App: AppRouteRegistry;
      }
    }
  `;
}

async function listedPaths(root: string): Promise<string[]> {
  const source = await readFile(join(root, 'src/app/app.routes.ts'), 'utf8');
  const union = /type AppRoutePath =([^;]*);/.exec(source)?.[1] ?? '';
  return [...union.matchAll(/'([^']*)'/g)].map((match) => match[1]);
}

function component(name: string): string {
  return `
    import { craftComponent, p } from '@craft-ts/component';
    export const ${name} = craftComponent('${name}', function* () { return p('${name}'); });
  `;
}
