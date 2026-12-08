// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('interpreter package boundary', () => {
  it('does not import Angular core directly', () => {
    const modules = join(import.meta.dirname, 'interpreter');
    const files = [
      join(import.meta.dirname, 'interpreter.ts'),
      ...readdirSync(modules)
        .filter((file) => file.endsWith('.ts'))
        .map((file) => join(modules, file)),
    ];

    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      expect(readFileSync(file, 'utf8')).not.toMatch(
        /from ['"]@angular\/core['"]/,
      );
    }
  });
});
