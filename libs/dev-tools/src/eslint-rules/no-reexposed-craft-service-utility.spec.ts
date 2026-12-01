import { createRequire } from 'node:module';
import { RuleTester } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-reexposed-craft-service-utility.cjs');

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
  languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module' },
});

ruleTester.run('no-reexposed-craft-service-utility', rule, {
  valid: [
    {
      name: 'an insertion exposing a service utility under its own key adds a member to the primitive',
      code: `
        craftService({ name: 'suite', providedIn: 'global' }, function* () {
          const originList = yield* craftComputed('originList', () => []);
          yield* query('suite', config, function* () {
            yield* craftExpose('origins', originList);
          });
        });
      `,
    },
  ],
  invalid: [
    {
      name: 'a service exposing a utility a second time under another key',
      code: `
        craftService({ name: 'suite', providedIn: 'global' }, function* () {
          const originList = yield* craftComputed('originList', () => []);
          yield* craftExpose('origins', originList);
        });
      `,
      errors: [{ messageId: 'reexposed' }],
    },
  ],
});
