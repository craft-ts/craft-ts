import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./no-delayed-transition.cjs');
const eventStarted = require('./no-event-started-timer.cjs');

const lint = (code: string) =>
  new RuleLinter({
    plugins: {
      craft: {
        rules: {
          'no-delayed-transition': rule,
          'no-event-started-timer': eventStarted,
        },
      },
    },
    rules: {
      'craft/no-delayed-transition': 'warn',
      'craft/no-event-started-timer': 'warn',
    },
  }).lintText(code, 'machine.ts')[0].messages;

const header = `
  import { craftStateMachine, on$, source$, transitionStep } from '@craft-ts/core';
  import { debounce, delay, interval, stepHeldFor, switchMap, throttle, timer } from '@craft-ts/stream';
`;

const machine = (step: string, before = '', imports = header) => `${imports}
  craftStateMachine('editor', function* () {
    yield* source$('saved$');
    yield* source$('change$');
  }, function* (context, transit) {
    ${before}
    return {
      reading: transitionStep(function* () {
        ${step}
      }),
    };
  });
`;

const rules = (code: string) => lint(code).map((message) => message.ruleId);

describe('no-delayed-transition', () => {
  it.each([
    [
      'delay',
      `yield* on$(context.saved$.pipe(delay(2_000)), () => transit());`,
    ],
    [
      'timer in a switchMap',
      `yield* on$(context.saved$.pipe(switchMap(() => timer(2_000))), () => transit());`,
    ],
    [
      'debounce',
      `yield* on$(context.change$.pipe(debounce(300)), () => transit());`,
    ],
    [
      'interval',
      `yield* on$(context.saved$.pipe(switchMap(() => interval(300))), () => transit());`,
    ],
    [
      'a guarded transit',
      `yield* on$(context.saved$.pipe(delay(1)), () => transit().pipe(transitionGuard(() => true)));`,
    ],
    [
      'a generator callback',
      `yield* on$(context.saved$.pipe(delay(1)), function* () { yield* transit(); });`,
    ],
    [
      'a local const',
      `const later$ = context.saved$.pipe(delay(1));
       yield* on$(later$, () => transit());`,
    ],
  ])('reports %s', (_label, step) => {
    const messages = lint(machine(step));
    expect(messages.map((message) => message.ruleId)).toEqual([
      'craft/no-delayed-transition',
    ]);
    // `reading` is the step being entered: naming it would be wrong advice.
    expect(messages[0]?.message).toContain('the name of the step to leave');
    expect(messages[0]?.message).not.toContain('reading');
  });

  it('follows a renamed import', () => {
    expect(
      rules(
        machine(
          `yield* on$(context.saved$.pipe(later(1)), () => transit());`,
          '',
          `import { on$, transitionStep as step, transitionStep } from '@craft-ts/core';
           import { delay as later } from '@craft-ts/stream';`,
        ),
      ),
    ).toEqual(['craft/no-delayed-transition']);
  });

  it('follows the transit parameter whatever its name', () => {
    expect(
      rules(`${header}
        craftStateMachine('editor', context, function* (context, go) {
          return { reading: transitionStep(function* () {
            yield* on$(context.saved$.pipe(delay(1)), () => go());
          }) };
        });
      `),
    ).toEqual(['craft/no-delayed-transition']);
  });

  it.each([
    [
      'stepHeldFor',
      `yield* on$(stepHeldFor('saved', 2_000), () => transit());`,
    ],
    [
      'an event without a delay',
      `yield* on$(context.saved$, () => transit());`,
    ],
    [
      'a delayed reaction that stays on the step',
      `yield* on$(context.change$.pipe(debounce(300)), () => patch());`,
    ],
    [
      'throttle',
      `yield* on$(context.change$.pipe(throttle(300)), () => transit());`,
    ],
  ])('accepts %s', (_label, step) => {
    expect(lint(machine(step))).toEqual([]);
  });

  it.each([
    [
      'a local delay',
      `import { on$, transitionStep } from '@craft-ts/core';
       const delay = (ms) => ms;`,
    ],
    [
      'the delay of another package',
      `import { on$, transitionStep } from '@craft-ts/core';
       import { delay } from 'rxjs';`,
    ],
  ])('accepts %s', (_label, imports) => {
    expect(
      lint(
        machine(
          `yield* on$(context.saved$.pipe(delay(1)), () => transit());`,
          '',
          imports,
        ),
      ),
    ).toEqual([]);
  });

  it('accepts a delay outside a machine', () => {
    expect(
      lint(`${header}
        function* feature(context, transit) {
          yield* on$(context.saved$.pipe(delay(1)), () => transit());
        }
      `),
    ).toEqual([]);
  });

  it('reports once, not also as an event-started timer', () => {
    expect(
      rules(
        machine(
          `yield* on$(done$.pipe(switchMap(() => timer(1))), () => transit());`,
          `const done$ = yield* source$('done$');`,
        ),
      ),
    ).toEqual(['craft/no-delayed-transition']);
  });

  it('reports once when the delayed stream is a local const', () => {
    expect(
      rules(
        machine(
          `const later$ = done$.pipe(switchMap(() => timer(1)));
           yield* on$(later$, () => transit());`,
          `const done$ = yield* source$('done$');`,
        ),
      ),
    ).toEqual(['craft/no-delayed-transition']);
  });

  it('leaves a timer that does not move the machine to no-event-started-timer', () => {
    expect(
      rules(
        machine(
          `yield* on$(done$.pipe(switchMap(() => timer(1))), () => patch());`,
          `const done$ = yield* source$('done$');`,
        ),
      ),
    ).toEqual(['craft/no-event-started-timer']);
  });
});
