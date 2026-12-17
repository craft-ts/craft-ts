import { createRequire } from 'node:module';
import { Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

const lint = (rule: string, code: string) =>
  new Linter().verify(
    code,
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tsParser },
      plugins: { craft: { rules: { [rule]: require(`./${rule}.cjs`) } } },
      rules: { [`craft/${rule}`]: 'error' },
    },
    { filename: 'feature.ts' },
  );

const header = `import { craftEffect, craftService, mutation, source$, state } from '@craft-ts/core';\nimport { toChanges, toStream } from '@craft-ts/stream';\n`;
const service = (body: string) =>
  `${header}craftService({ name: 's', providedIn: 'global' }, function* () {\n${body}\n});`;

describe('require-listener-cleanup', () => {
  const rule = 'require-listener-cleanup';

  it.each([
    [
      'removed in onCleanup',
      `yield* craftEffect('resize', (onCleanup) => {
        const onResize = () => undefined;
        window.addEventListener('resize', onResize);
        onCleanup(() => window.removeEventListener('resize', onResize));
      });`,
    ],
    [
      'tied to a signal',
      `yield* craftEffect('resize', (onCleanup) => {
        const abort = new AbortController();
        window.addEventListener('resize', () => undefined, { signal: abort.signal });
        onCleanup(() => abort.abort());
      });`,
    ],
    [
      'added once',
      `window.addEventListener('load', () => undefined, { once: true });`,
    ],
  ])('accepts a listener %s', (_, body) => {
    expect(lint(rule, service(body))).toEqual([]);
  });

  it('ignores code outside a Craft owner', () => {
    expect(
      lint(rule, `window.addEventListener('resize', () => undefined);`),
    ).toEqual([]);
  });

  it.each([
    [
      'with an inline handler',
      `yield* craftEffect('ping', () => { window.addEventListener('ping', () => undefined); });`,
    ],
    [
      'removed on a different target',
      `const handler = () => undefined;
       window.addEventListener('resize', handler);
       document.removeEventListener('resize', handler);`,
    ],
    [
      'with once disabled',
      `window.addEventListener('resize', () => undefined, { once: false });`,
    ],
    [
      'with an absent signal',
      `window.addEventListener('resize', () => undefined, { signal: undefined });`,
    ],
    [
      'removed for another event',
      `const handler = () => undefined;
       window.addEventListener('resize', handler);
       window.removeEventListener('scroll', handler);`,
    ],
  ])('reports a listener %s', (_, body) => {
    expect(lint(rule, service(body)).map((each) => each.ruleId)).toEqual([
      `craft/${rule}`,
    ]);
  });
});

describe('no-mutation-bound-to-state', () => {
  const rule = 'no-mutation-bound-to-state';
  const bound = (declaration: string, bridge = 'toStream') =>
    service(`const draft = yield* ${declaration};
      yield* mutation('save', {
        method: ${bridge}(draft),
        loader: function* ({ params }) { return params; },
      });`);

  it('accepts a mutation bound to an event', () => {
    expect(lint(rule, bound(`source$('draft$')`))).toEqual([]);
  });

  it('accepts a mutation called by the template', () => {
    expect(
      lint(
        rule,
        service(
          `yield* mutation('save', { method: (v: string) => v, loader: function* ({ params }) { return params; } });`,
        ),
      ),
    ).toEqual([]);
  });

  it('reports a mutation bound to a state', () => {
    expect(
      lint(rule, bound(`state('draft', '')`)).map((each) => each.message),
    ).toEqual([expect.stringContaining("runs whenever 'draft' takes a value")]);
  });

  // A restored value is a change too: `toChanges` skips the value the state
  // is created with, not the ones loaded after.
  it('reports a mutation bound to the changes of a state', () => {
    expect(
      lint(rule, bound(`state('draft', '')`, 'toChanges')).map(
        (each) => each.message,
      ),
    ).toEqual([expect.stringContaining("runs whenever 'draft' takes a value")]);
  });
});
