import { describe, expect, it } from 'vitest';
import {
  CRAFT_DI_DIAGNOSTIC_CODES,
  CRAFT_DI_DIAGNOSTICS,
} from '@craft-ts/core';
import { readDoc } from './read-doc';

const page = readDoc('../guide/diagnostics/dependency-injection.md');

/**
 * The page covers dependency-injection codes only, and says so. It is checked
 * in both directions against the list the injector types its `code` with, so
 * a new dependency-injection code cannot ship undocumented and the page cannot
 * document a code the injector never throws.
 */
describe('dependency-injection diagnostics reference', () => {
  it('documents every code the injector can emit', () => {
    for (const code of CRAFT_DI_DIAGNOSTIC_CODES) {
      expect(page).toContain(`### \`${code}\``);
    }
  });

  it('documents no code the injector cannot emit', () => {
    const documented = [...page.matchAll(/^### `(CRAFT_[A-Z_]+)`$/gm)].map(
      (match) => match[1],
    );

    expect(documented).toHaveLength(CRAFT_DI_DIAGNOSTIC_CODES.length);
    for (const code of documented) {
      expect(CRAFT_DI_DIAGNOSTIC_CODES).toContain(code);
    }
  });

  it('gives every code the title, cause, fix and example of the source', () => {
    for (const code of CRAFT_DI_DIAGNOSTIC_CODES) {
      const description = CRAFT_DI_DIAGNOSTICS[code];
      expect(page).toContain(`### \`${code}\`\n\n${description.title}.\n`);
      expect(page).toContain(`- **Cause** — ${description.cause}`);
      expect(page).toContain(`- **Fix** — ${description.fix}`);
      expect(page).toContain(`- **Example** — \`${description.example}\``);
    }
  });

  it('states its scope instead of promising every diagnostic', () => {
    expect(page).toMatch(/^# Dependency-injection diagnostics$/m);
    expect(page).toContain('dependency-injection errors only');
    expect(page).toContain('not a catalogue of every `CRAFT_*`');
  });
});
