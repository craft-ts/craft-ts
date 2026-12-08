import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const workspaceRoot = fileURLToPath(
  new URL('../../..', import.meta.url),
);

export type PackageEntryPoint = {
  /** The import specifier a consumer writes, e.g. `@craft-ts/core/server`. */
  readonly specifier: string;
  readonly packageName: string;
  /** Absolute path of the workspace source file behind that specifier. */
  readonly source: string;
  readonly published: boolean;
};

type ExportTarget =
  | string
  | { readonly types?: string; readonly default?: string };

const sourceOf = (packageDir: string, target: ExportTarget): string | null => {
  const declared =
    typeof target === 'string' ? target : (target.types ?? target.default);
  if (!declared) return null;
  // The manifests point at the emitted declarations; the workspace keeps the
  // source beside them (`src/x.d.ts` ← `src/x.ts`), or under `src/` when the
  // package emits to `dist/`. A hand-written declaration (`.d.cts` beside a
  // `.cjs`) is its own source.
  const candidate = declared
    .replace(/\.d\.(c|m)?ts$/, '.$1ts')
    .replace(/\.(c|m)?js$/, '.$1ts');
  for (const path of [
    candidate,
    candidate.replace(/^\.\/dist\//, './src/'),
    declared,
  ]) {
    const absolute = join(packageDir, path);
    if (existsSync(absolute)) return absolute;
  }
  return null;
};

/**
 * Every entry point declared by the `exports` field of a libs/* or packages/*
 * manifest, resolved to its workspace source. `published` is false for a
 * private package.
 */
export const packageEntryPoints = (): PackageEntryPoint[] =>
  ['libs', 'packages'].flatMap((group) =>
    readdirSync(join(workspaceRoot, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const packageDir = join(workspaceRoot, group, entry.name);
        const manifestPath = join(packageDir, 'package.json');
        if (!existsSync(manifestPath)) return [];
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
          readonly name?: string;
          readonly private?: boolean;
          readonly exports?: Record<string, ExportTarget>;
        };
        const { name, exports } = manifest;
        if (!name || !exports) return [];

        return Object.entries(exports).flatMap(([subpath, target]) => {
          if (subpath === './package.json') return [];
          const source = sourceOf(packageDir, target);
          if (!source) {
            throw new Error(
              `${group}/${entry.name}/package.json: no workspace source for "${subpath}"`,
            );
          }
          return [
            {
              specifier: subpath === '.' ? name : `${name}/${subpath.slice(2)}`,
              packageName: name,
              source,
              published: manifest.private !== true,
            },
          ];
        });
      }),
  );
