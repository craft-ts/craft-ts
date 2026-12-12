import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeDependencyGraph } from './dependency-graph';
import { loadDependencyGraphForCommand } from './dependency-graph-cache';
import { collectRouteNavigations } from './route-path-param-navigation';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});

const defaults = {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    types: [],
  },
};

async function checkout(root: string) {
  await mkdir(join(root, 'src'), { recursive: true });
  await writeFile(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      extends: './tsconfig.base.json',
      include: ['src/**/*.ts'],
    }),
  );
  await writeFile(join(root, 'tsconfig.base.json'), JSON.stringify(defaults));
  await writeFile(
    join(root, 'src', 'counter.ts'),
    `
    import { initial } from '../initial.js';
    declare function craftService(options: unknown, factory: () => unknown): unknown;
    declare function state(name: string, value: number): unknown;
    export const counter = craftService({ name: 'counter' }, () => {
      return { count: state('count', initial) };
    });
  `,
  );
  await writeFile(join(root, 'initial.ts'), 'export const initial = 1;');
  return root;
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'craft-graph-cache-'));
  temporary.push(root);
  return {
    cacheDirectory: join(root, 'cache'),
    first: await checkout(join(root, 'first')),
    second: await checkout(join(root, 'second')),
  };
}

describe('craft graph cache', () => {
  it('shares identical programs across worktrees and invalidates imported files and inherited options', async () => {
    const { cacheDirectory, first, second } = await fixture();
    const local = { cacheDirectory };
    const cold = await loadDependencyGraphForCommand({ rootDir: first }, local);
    expect(cold.cache).toBe('miss');
    expect(cold.graph.nodes.some((node) => node.label === 'counter')).toBe(
      true,
    );

    await writeFile(join(second, 'README.md'), 'Unrelated documentation.');
    const warm = await loadDependencyGraphForCommand(
      { rootDir: second },
      local,
    );
    expect(warm.cache).toBe('hit');
    expect(warm.graph).toEqual(analyzeDependencyGraph({ rootDir: second }));
    expect(JSON.stringify(warm.graph)).not.toContain(first);

    await writeFile(join(second, 'initial.ts'), 'export const initial = 2;');
    expect(
      (await loadDependencyGraphForCommand({ rootDir: second }, local)).cache,
    ).toBe('miss');

    await writeFile(
      join(second, 'tsconfig.base.json'),
      JSON.stringify({
        compilerOptions: { ...defaults.compilerOptions, strict: true },
      }),
    );
    expect(
      (await loadDependencyGraphForCommand({ rootDir: second }, local)).cache,
    ).toBe('miss');
  });

  it('distinguishes upstream source path selections in the graph cache', async () => {
    const { cacheDirectory, first } = await fixture();
    await writeFile(join(first, 'src/other.ts'), 'export const other = 1;');
    const options = { rootDir: first };
    const storage = { cacheDirectory };
    const complete = await loadDependencyGraphForCommand(options, storage);
    const scopedOptions = { ...options, sourcePaths: ['src/other.ts'] };
    const scoped = await loadDependencyGraphForCommand(scopedOptions, storage);
    expect(complete.graph.nodes.some((node) => node.label === 'counter')).toBe(
      true,
    );
    expect(scoped.cache).toBe('miss');
    expect(scoped.graph).toEqual(analyzeDependencyGraph(scopedOptions));
    expect(scoped.graph.nodes.some((node) => node.label === 'counter')).toBe(
      false,
    );
    expect(
      (await loadDependencyGraphForCommand(scopedOptions, storage)).cache,
    ).toBe('hit');
  });

  it('restores the architecture graph across worktrees and rescans only changed navigation files', async () => {
    const { cacheDirectory, first, second } = await fixture();
    const navigation = (
      target: string,
    ) => `import { CraftRouter } from '@craft-ts/core';
export function* navigate() {
  const router = yield* CraftRouter();
  router.navigate({ to: '${target}/:userId', params: { userId: currentUser } })
}
`;
    for (const root of [first, second]) {
      await writeFile(join(root, 'src/users.ts'), navigation('users'));
      await writeFile(join(root, 'src/members.ts'), navigation('members'));
      await writeFile(
        join(root, 'src/current-user.ts'),
        'declare function userId(): string; const currentUser = userId();',
      );
    }
    const firstOptions = {
      rootDir: first,
      collectors: [collectRouteNavigations],
    };
    const secondOptions = { ...firstOptions, rootDir: second };
    const local = { cacheDirectory };

    const cold = await loadDependencyGraphForCommand(firstOptions, local);
    expect(cold.cache).toBe('miss');
    expect(cold.routeNavigations).toEqual({ hits: 0, misses: 2 });
    expect(
      cold.graph.nodes.filter((node) => node.kind === 'route-navigation'),
    ).toHaveLength(2);

    const restored = await loadDependencyGraphForCommand(secondOptions, local);
    expect(restored.cache).toBe('hit');
    expect(restored.graph).toEqual(analyzeDependencyGraph(secondOptions));

    await writeFile(
      join(second, 'src/users.ts'),
      `// A new line.
${navigation('users')}`,
    );
    const edited = await loadDependencyGraphForCommand(secondOptions, local);
    expect(edited.cache).toBe('miss');
    expect(edited.routeNavigations).toEqual({ hits: 1, misses: 1 });
    expect(edited.graph).toEqual(analyzeDependencyGraph(secondOptions));
    expect(edited.graph.nodes).toContainEqual(
      expect.objectContaining({
        kind: 'route-navigation',
        filePath: join(second, 'src/users.ts'),
        line: 5,
      }),
    );

    // The call syntax is unchanged, while resolution of its argument now
    // differs in a separate file. A reused scan must observe the new symbol.
    await writeFile(
      join(second, 'src/current-user.ts'),
      'const currentUser = "Ada";',
    );
    const changedBinding = await loadDependencyGraphForCommand(
      secondOptions,
      local,
    );
    expect(changedBinding.routeNavigations).toEqual({ hits: 2, misses: 0 });
    expect(changedBinding.graph).toEqual(analyzeDependencyGraph(secondOptions));
    expect(
      changedBinding.graph.nodes.some(
        (node) => node.kind === 'route-navigation',
      ),
    ).toBe(false);
  });

  it('runs unknown collectors directly even when they use the same name', async () => {
    const { cacheDirectory, first } = await fixture();
    const customCollector = {
      name: collectRouteNavigations.name,
      collect: () => ({
        nodes: [{ id: 'custom', kind: 'service' as const, label: 'Custom' }],
      }),
    };
    const result = await loadDependencyGraphForCommand(
      { rootDir: first, collectors: [customCollector] },
      { cacheDirectory },
    );
    expect(result.cache).toBe('disabled');
    expect(result.graph.nodes).toContainEqual(
      expect.objectContaining({ id: 'custom' }),
    );
  });

  it('recreates corrupt entries and offers uncached analysis', async () => {
    const { cacheDirectory, first } = await fixture();
    const options = { rootDir: first };
    expect(
      (await loadDependencyGraphForCommand(options, { cacheDirectory })).cache,
    ).toBe('miss');
    const [entry] = await readdir(cacheDirectory);
    expect(entry).toBeDefined();
    await writeFile(join(cacheDirectory, entry!), '{"payload":"broken"}');
    expect(
      (await loadDependencyGraphForCommand(options, { cacheDirectory })).cache,
    ).toBe('miss');
    expect(
      (await loadDependencyGraphForCommand(options, { cacheDirectory })).cache,
    ).toBe('hit');
    expect(
      (
        await loadDependencyGraphForCommand(options, {
          cacheDirectory,
          enabled: false,
        })
      ).cache,
    ).toBe('disabled');
    const unavailable = await loadDependencyGraphForCommand(options, {
      cacheDirectory: join(cacheDirectory, entry!),
    });
    expect(unavailable.cache).toBe('unavailable');
    expect(unavailable.graph).toEqual(analyzeDependencyGraph(options));
  });
});
