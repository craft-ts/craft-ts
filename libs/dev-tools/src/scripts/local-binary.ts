import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The value `read` gives for `rootDir` or its closest parent that has one. */
function closest<T>(
  rootDir: string,
  read: (directory: string) => T | undefined,
): T | undefined {
  let current = rootDir;
  while (true) {
    const value = read(current);
    if (value !== undefined) return value;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/** Path of an installed command, looked up from `rootDir` to its parents. */
export function findLocalBinary(
  rootDir: string,
  name: string,
): string | undefined {
  return closest(rootDir, (directory) => {
    const candidate = join(directory, 'node_modules', '.bin', name);
    return existsSync(candidate) ? candidate : undefined;
  });
}

function declaresTsrs(directory: string): true | undefined {
  const manifest = join(directory, 'package.json');
  if (!existsSync(manifest)) return undefined;
  const { dependencies, devDependencies } = JSON.parse(
    readFileSync(manifest, 'utf8'),
  ) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  return dependencies?.['tsrs'] || devDependencies?.['tsrs'] ? true : undefined;
}

/**
 * The command that type-checks a project: `tsrs` when the project depends on
 * it, as generated ones do, `tsc` otherwise.
 *
 * `tsrs` being installed is not enough: it comes with this package, also in
 * projects that chose to type-check with another version of TypeScript.
 */
export function findTypeChecker(rootDir: string): string | undefined {
  return (
    (closest(rootDir, declaresTsrs)
      ? findLocalBinary(rootDir, 'tsrs')
      : undefined) ?? findLocalBinary(rootDir, 'tsc')
  );
}
