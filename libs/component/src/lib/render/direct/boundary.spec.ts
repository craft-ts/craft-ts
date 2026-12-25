// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const directDirectory = import.meta.dirname;
const renderDirectory = join(directDirectory, '..');
const sourceDirectory = join(renderDirectory, '../..');

/** Every specifier of `from '…'`, `import '…'` and `import('…')`. */
function specifiersOf(source: string): string[] {
  return Array.from(
    source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"\n]+)\1/g),
    (match) => match[2],
  );
}

/** Whether `specifier`, written in `file`, points into `render/direct`. */
function reachesDirect(file: string, specifier: string): boolean {
  if (!specifier.startsWith('.')) return specifier.includes('render/direct');
  const target = resolve(dirname(file), specifier);
  return target === directDirectory || target.startsWith(directDirectory + sep);
}

function typescriptFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => join(directory, file));
}

function filesReachingDirect(files: readonly string[]): string[] {
  return files.filter((file) =>
    specifiersOf(readFileSync(file, 'utf8')).some((specifier) =>
      reachesDirect(file, specifier),
    ),
  );
}

describe('direct engine boundary', () => {
  const interpreter = [
    join(renderDirectory, 'interpreter.ts'),
    join(sourceDirectory, 'index.ts'),
    ...typescriptFiles(join(renderDirectory, 'interpreter')),
  ];

  it('reads the current engine and the package entry point', () => {
    const names = interpreter.map((file) => relative(sourceDirectory, file));

    expect(names).toContain(join('lib', 'render', 'interpreter.ts'));
    expect(names).toContain('index.ts');
    expect(names).toContain(
      join('lib', 'render', 'interpreter', 'mount-node.ts'),
    );
  });

  it('is not imported by the current engine or the package entry point', () => {
    expect(filesReachingDirect(interpreter)).toEqual([]);
  });

  it('is not imported by any other production source', () => {
    const others = typescriptFiles(sourceDirectory).filter(
      (file) =>
        !file.startsWith(directDirectory + sep) && !file.endsWith('.spec.ts'),
    );

    expect(others.length).toBeGreaterThan(interpreter.length);
    expect(filesReachingDirect(others)).toEqual([]);
  });

  it('does not import Angular core directly', () => {
    const files = typescriptFiles(directDirectory);

    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      expect(specifiersOf(readFileSync(file, 'utf8'))).not.toContain(
        '@angular/core',
      );
    }
  });

  it('detects the ways a source can import the direct engine', () => {
    const file = join(renderDirectory, 'bridge.ts');
    const nested = join(renderDirectory, 'interpreter', 'mount-node.ts');
    const found = (from: string, source: string) =>
      specifiersOf(source).some((specifier) => reachesDirect(from, specifier));

    expect(found(file, `import { a } from './direct/install';`)).toBe(true);
    expect(found(nested, `import "../direct/install";`)).toBe(true);
    expect(found(file, `await import('./direct/install');`)).toBe(true);
    expect(found(file, `import { a } from './interpreter/mount-node';`)).toBe(
      false,
    );
  });
});
