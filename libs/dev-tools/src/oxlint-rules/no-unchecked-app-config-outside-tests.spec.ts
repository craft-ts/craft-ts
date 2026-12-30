import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const rule = require('./no-unchecked-app-config-outside-tests.cjs');

const MESSAGE =
  'uncheckedAppConfig turns off the check that every route, screen and root component finds its services. Use it in tests only; here, pass the config to the start call and provide what it reports as missing.';

function lint(source: string, fileName = 'main.ts'): string[] {
  const linter = new RuleLinter({
    plugins: { local: { rules: { checked: rule } } },
    rules: { 'local/checked': 'error' },
  });
  return linter
    .lintText(source, fileName)[0]
    .messages.map((message) => message.message);
}

describe('no-unchecked-app-config-outside-tests', () => {
  it.each([
    [
      'a named import',
      `import { uncheckedAppConfig } from '@craft-ts/component/testing';`,
    ],
    [
      'an aliased import from the main entry',
      `import { uncheckedAppConfig as skip } from '@craft-ts/component';`,
    ],
    [
      'a re-export',
      `export { uncheckedAppConfig } from '@craft-ts/component/testing';`,
    ],
    [
      'a namespace member',
      `import * as testing from '@craft-ts/component/testing';
testing.uncheckedAppConfig(config);`,
    ],
    [
      'a destructured dynamic import',
      `const { uncheckedAppConfig } = await import('@craft-ts/component/testing');`,
    ],
    [
      'a dynamic import member',
      `(await import('@craft-ts/component/testing')).uncheckedAppConfig(config);`,
    ],
  ])('reports %s', (_, source) => {
    expect(lint(source)).toEqual([MESSAGE]);
  });

  it.each(['app.spec.ts', 'app.test.ts', 'e2e/start.ts', 'src/tests/start.ts'])(
    'allows it in %s',
    (fileName) => {
      expect(
        lint(
          `import { uncheckedAppConfig } from '@craft-ts/component/testing';`,
          fileName,
        ),
      ).toEqual([]);
    },
  );

  it('does not take a folder that only ends like a test folder', () => {
    expect(
      lint(
        `import { uncheckedAppConfig } from '@craft-ts/component/testing';`,
        'src/contests/start.ts',
      ),
    ).toEqual([MESSAGE]);
  });

  it('ignores the same name from elsewhere and other testing helpers', () => {
    expect(
      lint(`import { uncheckedAppConfig } from './my-config';
import { mountCraftComponent } from '@craft-ts/component/testing';
export { uncheckedAppConfig };`),
    ).toEqual([]);
  });
});
