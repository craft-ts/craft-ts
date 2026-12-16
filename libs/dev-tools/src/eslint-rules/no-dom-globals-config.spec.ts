import { ESLint } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const noDomGlobals = require('./no-dom-globals-config.cjs');
const libsRoot = fileURLToPath(new URL('../../../', import.meta.url));

async function lint(code: string): Promise<readonly string[]> {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      { files: ['**/*.ts'], languageOptions: { parser: tsParser } },
      noDomGlobals,
    ],
  });
  const [result] = await eslint.lintText(code, { filePath: 'fixture.ts' });
  return result.messages.map((message) => message.message);
}

describe('no DOM globals in libs', () => {
  it('reports an unbound `name`, which lib.dom lets type-check', async () => {
    const messages = await lint(
      `export function insertSelect(selector: string) {
        return { path: \`\${name}.state\`, selector };
      }`,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Declare or rename the variable');
  });

  it('names the injected boundary when there is one', async () => {
    expect((await lint(`export const url = origin;`))[0]).toContain(
      'BrowserLocation.origin',
    );
  });

  it('accepts a bound name and an explicit browser read', async () => {
    expect(
      await lint(
        `export const path = (name: string) => [name, window.name, globalThis.status];`,
      ),
    ).toEqual([]);
  });

  it('is enabled by every lib', async () => {
    const libs = readdirSync(libsRoot).filter((lib) =>
      existsSync(`${libsRoot}${lib}/package.json`),
    );
    const missing: string[] = [];
    for (const lib of libs) {
      const config = await new ESLint({
        cwd: `${libsRoot}${lib}`,
      }).calculateConfigForFile('src/fixture.ts');
      const rule = config.rules?.['no-restricted-globals'];
      if (rule?.[0] !== 2) missing.push(lib);
    }
    expect(libs.length).toBeGreaterThan(10);
    expect(missing).toEqual([]);
  }, 60_000);
});
