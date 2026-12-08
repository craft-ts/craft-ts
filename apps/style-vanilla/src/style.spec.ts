import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { registeredClasses } from '@craft-ts/style';
import { findProjectStyleModules } from '@craft-ts/style/vite';
import { badge } from './badge.style.ts';

/**
 * `@craft-ts/style` in an application with no CraftTS renderer: plain DOM, a
 * Vite build, and nothing from `@craft-ts/core` or `@craft-ts/component`.
 */
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const atomsOf = (className: string) => className.split(' ');

interface Bundle {
  readonly css: string;
  readonly modules: readonly string[];
}

/** The production build, in memory, through the app's own `vite.config.ts`. */
async function buildApp(): Promise<Bundle> {
  const result = await build({
    configFile: join(appRoot, 'vite.config.ts'),
    logLevel: 'silent',
    build: { write: false },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(
    (entry) => ('output' in entry ? entry.output : []),
  );
  return {
    css: outputs
      .flatMap((file) =>
        file.type === 'asset' && file.fileName.endsWith('.css')
          ? [String(file.source)]
          : [],
      )
      .join('\n'),
    modules: outputs.flatMap((file) =>
      file.type === 'chunk' ? file.moduleIds : [],
    ),
  };
}

describe('style-vanilla — @craft-ts/style without CraftTS', () => {
  let bundle: Bundle;
  beforeAll(async () => {
    bundle = await buildApp();
  });

  it('extracts the sheets of the app, and only those', async () => {
    // `@craft-ts/component` is looked for by default; it is not installed
    // here, so it contributes nothing instead of failing.
    const files = await findProjectStyleModules(appRoot);
    expect(files.map((file) => relative(appRoot, file))).toEqual([
      'src/badge.style.ts',
    ]);
  });

  it('emits the CSS of every generated class into the production bundle', () => {
    for (const atom of [...atomsOf(badge.root), ...atomsOf(badge.dot)]) {
      expect(bundle.css).toContain(`.${atom}`);
    }
    // The variant is a state attribute on the element, not a second class.
    expect(bundle.css).toMatch(/\[data-tone=['"]?danger['"]?\]/);
  });

  it('bundles the style vocabulary and no CraftTS renderer', () => {
    const workspaceModules = bundle.modules.map((id) =>
      relative(resolve(appRoot, '../..'), id),
    );
    expect(
      workspaceModules.filter((id) =>
        /^libs\/(core|component)\/|@craft-ts\/(core|component)/.test(id),
      ),
    ).toEqual([]);
    expect(
      workspaceModules.some((id) => id.startsWith('libs/style/src/lib/')),
    ).toBe(true);
    expect(workspaceModules).toContain('apps/style-vanilla/src/badge.ts');
  });

  it('infers the variant contract from the sheet', () => {
    const root = registeredClasses().find(
      (entry) => entry.key === 'badge-root',
    );
    // Only the point the sheet actually uses enters the contract.
    expect(root?.axes).toEqual({ tone: ['danger'] });
  });
});
