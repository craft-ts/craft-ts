/**
 * Test fixtures: imports the hyperscript helpers a snippet calls from
 * `@craft-ts/component`, which the rules require before they see an element.
 * The import goes last (imports are hoisted), so reported lines and columns
 * stay those of the snippet.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { NAMED_HTML_HELPER_SET } = require('./html-helpers.cjs');

const HELPERS: readonly string[] = [
  ...NAMED_HTML_HELPER_SET,
  'h',
  'heading',
  'customElement',
];

export function withComponentImports(code: string): string {
  const used = HELPERS.filter(
    (name) =>
      new RegExp(`(?<![\\w$.])${name}\\(`).test(code) &&
      !new RegExp(
        `(?:function|const|let)\\s+${name}\\b|import\\s*\\{[^}]*\\b${name}\\b`,
      ).test(code),
  );
  return used.length
    ? `${code}\nimport { ${used.join(', ')} } from '@craft-ts/component';\n`
    : code;
}
