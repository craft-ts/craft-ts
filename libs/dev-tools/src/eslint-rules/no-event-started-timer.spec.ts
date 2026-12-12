import { createRequire } from 'node:module';
import { Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-event-started-timer.cjs');

const lint = (code: string) =>
  new Linter().verify(
    code,
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tsParser },
      plugins: { craft: { rules: { 'no-event-started-timer': rule } } },
      rules: { 'craft/no-event-started-timer': 'error' },
    },
    { filename: 'counter.ts' },
  );

const header = `
  import { craftService, source$, state } from '@craft-ts/core';
  import { interval, never, streamSignal, switchMap, timer, toStream, debounceTime } from '@craft-ts/stream';
`;

const service = (body: string) => `${header}
  craftService({ name: 'counter', providedIn: 'toProvide' }, function* () {
    const toggled$ = yield* source$('toggled$');
    const running = yield* state('running', false);
    ${body}
  });
`;

describe('no-event-started-timer', () => {
  it('accepts a timer derived from state', () => {
    expect(
      lint(
        service(`yield* streamSignal('ticks', toStream(running).pipe(
        switchMap((on) => (on ? interval(1000) : never()))));`),
      ),
    ).toEqual([]);
  });

  it('accepts an event stream that starts no timer, debounce included', () => {
    expect(
      lint(
        service(
          `yield* streamSignal('typed', toggled$.pipe(debounceTime(200)));`,
        ),
      ),
    ).toEqual([]);
  });

  it.each(['timer', 'interval'])('reports %s started by a source$', (name) => {
    const messages = lint(
      service(`yield* streamSignal('ticks', toggled$.pipe(
        switchMap(function* () { return (yield* running()) ? ${name}(1000) : never(); })));`),
    );
    expect(messages.map((each) => each.message)).toEqual([
      expect.stringContaining(`'${name}' only starts when 'toggled$' emits`),
    ]);
  });

  it('ignores a shadowed timer binding', () => {
    expect(
      lint(
        service(`
      function other(timer: (delay: number) => unknown) {
        toggled$.pipe(switchMap(() => timer(120)));
      }
    `),
      ),
    ).toEqual([]);
  });

  it('ignores a timer that is not the stream one', () => {
    expect(
      lint(`import { source$ } from '@craft-ts/core';
        import { timer } from './my-timer';
        function* factory() {
          const done$ = yield* source$('done$');
          done$.pipe(timer(1));
        }`),
    ).toEqual([]);
  });
});
