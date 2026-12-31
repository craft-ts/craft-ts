import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./require-reactive-template-bindings.cjs');
const plugin = require('./index.cjs');
const tempDirectories: string[] = [];

describe('require-reactive-template-bindings', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('reports a direct read in a generic component', async () => {
    const result = await lintFixture(`
      declare const SIGNAL: unique symbol;
      type Signal<T> = (() => T) & { readonly [SIGNAL]: true };
      declare const count: Signal<number>;
      declare function craftGenericComponent(...args: unknown[]): unknown;

      craftGenericComponent('Table', <T,>(inputs: T) =>
        p(\`Count: \${count()}\`),
      );
    `);

    expect(result).toEqual([
      'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
    ]);
  });

  it('is enabled as an error by the recommended preset', () => {
    expect(
      plugin.configs.recommended.rules[
        'craft-ts/require-reactive-template-bindings'
      ],
    ).toBe('error');
  });

  it('reports direct reactive reads in text and element properties', async () => {
    const messages = await lintFixture(`
      declare const SIGNAL: unique symbol;
      type Signal<T> = (() => T) & { readonly [SIGNAL]: true };
      declare const count: Signal<number>;
      declare const disabled: Signal<boolean>;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () =>
        div({ class: { disabled: disabled() } }, [
          p(\`Count: \${count()}\`),
        ]),
      );
    `);

    expect(messages).toEqual([
      'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
      'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
    ]);
  });

  it('allows granular bindings, events, outputs, and static values', async () => {
    const messages = await lintFixture(`
      declare const YIELDABLE_VALUE: unique symbol;
      type CraftValue<T> = (() => T) & { readonly [YIELDABLE_VALUE]: 'value' };
      declare const value: CraftValue<string>;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () =>
        div({
          title: () => value(),
          click: () => console.log(value()),
        }, [
          p('Static'),
          p(() => value()),
          Child({ onReset: () => console.log(value()) }),
        ]),
      );
    `);

    expect(messages).toEqual([]);
  });

  it('reports derived business calls inside reactive bindings', async () => {
    const messages = await lintFixture(`
      declare const YIELDABLE_VALUE: unique symbol;
      type CraftValue<T> = (() => T) & { readonly [YIELDABLE_VALUE]: 'value' };
      type Answers = { readonly selected: string };
      declare const store: { readonly answers: CraftValue<Answers> };
      declare function isChoiceSelected(
        answers: Answers,
        questionId: string,
        choiceValue: string,
      ): boolean;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () =>
        button({
          'data-selected': function* () {
            return isChoiceSelected(
              yield* store.answers(),
              'question',
              'choice',
            );
          },
        }, 'Choice'),
      );
    `);

    expect(messages).toEqual([
      'Do not call a derived helper or data transformation from a reactive Craft template binding. Expose the value through an insertion or service computed, then bind that value.',
    ]);
  });

  it('reports derived calls after a reactive value has been assigned locally', async () => {
    const messages = await lintFixture(`
      declare const YIELDABLE_VALUE: unique symbol;
      type CraftValue<T> = (() => T) & { readonly [YIELDABLE_VALUE]: 'value' };
      type Saved = { readonly createdAt: string };
      declare const item: CraftValue<Saved>;
      declare const sessionDate: { format(date: Date): string };
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () =>
        span(function* () {
          const saved = yield* item();
          return sessionDate.format(new Date(saved.createdAt));
        }),
      );
    `);

    expect(messages).toEqual([
      'Do not call a derived helper or data transformation from a reactive Craft template binding. Expose the value through an insertion or service computed, then bind that value.',
    ]);
  });

  it('reports joining derived names inside a reactive binding', async () => {
    const messages = await lintFixture(`
      declare const YIELDABLE_VALUE: unique symbol;
      type CraftValue<T> = (() => T) & { readonly [YIELDABLE_VALUE]: 'value' };
      declare const selectedNames: CraftValue<readonly string[]>;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () =>
        span(function* () {
          return (yield* selectedNames()).join(', ');
        }),
      );
    `);

    expect(messages).toEqual([
      'Do not call a derived helper or data transformation from a reactive Craft template binding. Expose the value through an insertion or service computed, then bind that value.',
    ]);
  });

  it('reports zero-argument derived helpers but allows renderer and structural callbacks', async () => {
    const messages = await lintFixture(`
      declare function loadLabel(): string;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () => [
        span(function* () { return loadLabel(); }),
        ifNode('ready', () => true, () => p('Ready'), () => p('Waiting')),
      ]);
    `);

    expect(messages).toEqual([
      'Do not call a derived helper or data transformation from a reactive Craft template binding. Expose the value through an insertion or service computed, then bind that value.',
    ]);
  });

  it('allows presentation conversion around reactive reads', async () => {
    const messages = await lintFixture(`
      declare const YIELDABLE_VALUE: unique symbol;
      type CraftValue<T> = (() => T) & { readonly [YIELDABLE_VALUE]: 'value' };
      declare const value: CraftValue<number>;
      declare function safeResourceUrl(value: unknown): string;
      declare function safeLocalImageUrl(value: unknown): string;
      declare function assign(token: unknown, value: unknown): object;
      declare const fill: unknown;
      declare const unit: { pct(value: number): unknown };
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () => [
        p({
          'data-value': function* () {
            return String(yield* value());
          },
        }, 'Value'),
        img({
          src: function* () {
            return safeResourceUrl(yield* value());
          },
        }),
        img({
          src: function* () {
            return safeLocalImageUrl(yield* value());
          },
        }),
        div({
          style: function* () {
            return assign(fill, yield* value());
          },
        }),
        div({
          style: function* () {
            return assign(fill, unit.pct(yield* value()));
          },
        }),
      ]);
    `);

    expect(messages).toEqual([]);
  });

  it('allows message interpolation helpers around reactive reads', async () => {
    const messages = await lintFixture(`
      declare const YIELDABLE_VALUE: unique symbol;
      type CraftValue<T> = (() => T) & { readonly [YIELDABLE_VALUE]: 'value' };
      type Messages = { queueSummary(items: number): string };
      declare const t: CraftValue<Messages>;
      declare const count: CraftValue<number>;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () =>
        p({ title: function* () {
          return (yield* t()).queueSummary(yield* count());
        }}, 'Queue'),
      );
    `);

    expect(messages).toEqual([]);
  });

  it('reads a heading content function as its text binding', async () => {
    const messages = await lintFixture(`
      declare const YIELDABLE_VALUE: unique symbol;
      type CraftValue<T> = (() => T) & { readonly [YIELDABLE_VALUE]: 'value' };
      type Messages = { title: string };
      declare const t: CraftValue<Messages>;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () => [
        heading(function* () {
          return (yield* t()).title;
        }),
        heading({ id: 'title' }, function* () {
          return (yield* t()).title;
        }),
      ]);
    `);

    expect(messages).toEqual([]);
  });

  it('checks structural branch templates but not their nested bindings', async () => {
    const messages = await lintFixture(`
      declare const INPUT_BRAND: unique symbol;
      type Input<T> = (() => T) & { readonly [INPUT_BRAND]: T };
      declare const value: Input<string>;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () =>
        ifNode(condition,
          () => p(value()),
          () => p(() => value()),
        ),
      );
    `);

    expect(messages).toEqual([
      'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
    ]);
  });

  it('checks eager collection templates and allows reactive block sources', async () => {
    const messages = await lintFixture(`
      declare const SIGNAL: unique symbol;
      type Signal<T> = (() => T) & { readonly [SIGNAL]: true };
      declare const value: Signal<string>;
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () => [
        [1].map((item) => option({ selected: item === value() }, item)),
        matchNode.exhaustive(() => value(), 'code', {
          failure: () => p(value()),
        }),
      ]);
    `);

    expect(messages).toEqual([
      'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
      'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
    ]);
  });

  it('treats the handlers of catchNode.exhaustive as templates, not bindings', async () => {
    const messages = await lintFixture(`
      declare const SIGNAL: unique symbol;
      type Signal<T> = (() => T) & { readonly [SIGNAL]: true };
      declare const value: Signal<string>;
      declare const I18n: { translate(key: string): string };
      declare function craftComponent(...args: unknown[]): unknown;

      craftComponent('Demo', () => [
        p('Data').pipe(
          catchNode.exhaustive({
            HttpError: () => p(I18n.translate('home.error')),
          }),
        ),
        p('Data').pipe(
          catchNode.exhaustive({
            HttpError: () => p(value()),
          }),
        ),
      ]);
    `);

    // A translated text is fine; an eager read in the same place is not.
    expect(messages).toEqual([
      'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
    ]);
  });

  it('treats the handlers of fieldErrorNode.exhaustive as templates', async () => {
    const messages = await lintFixture(`
      ${DECLARATIONS}
      craftComponent('Demo', () =>
        form().pipe(
          fieldErrorNode.exhaustive({
            password: {
              minLength: ({ exception }: { exception: { payload: number } }) =>
                p(\`Use at least \${exception.payload} characters.\`),
              required: () => p(count()),
            },
          }),
        ),
      );
    `);

    expect(messages).toEqual([
      'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
    ]);
  });

  it('reports text composed inside a binding', async () => {
    const messages = await lintFixture(`
      ${DECLARATIONS}
      craftComponent('Demo', () => [
        p(function* () { return \`\${yield* count()} items\`; }),
        p(function* () { return 'Order ' + (yield* count()); }),
        p(function* () { return (yield* label()) + (yield* label()); }),
      ]);
    `);

    expect(messages).toEqual([COMPOSED, COMPOSED, COMPOSED]);
  });

  it('reports a calculation inside a binding', async () => {
    const messages = await lintFixture(`
      ${DECLARATIONS}
      craftComponent('Demo', () =>
        p(function* () { return (yield* count()) * 12; }),
      );
    `);

    expect(messages).toEqual([ARITHMETIC]);
  });

  it('reports one message per expression', async () => {
    const messages = await lintFixture(`
      ${DECLARATIONS}
      declare function format(value: number): string;
      craftComponent('Demo', () => [
        p(function* () {
          return (yield* count()) + (yield* count()) + (yield* count());
        }),
        p(function* () { return \`\${(yield* count()) * 2} items\`; }),
        p(function* () { return \`\${format(yield* count())} items\`; }),
        p(function* () { return \`\${String((yield* count()) + 1)} items\`; }),
        p(function* () { return format(Math.round(yield* count())) + '!'; }),
      ]);
    `);

    expect(messages).toEqual([
      ARITHMETIC,
      COMPOSED,
      COMPOSED,
      COMPOSED,
      COMPOSED,
    ]);
  });

  it('allows comparisons but not a calculation in an operand', async () => {
    const messages = await lintFixture(`
      ${DECLARATIONS}
      craftComponent('Demo', () => [
        button({
          disabled: function* () { return (yield* count()) === 1; },
          hidden: function* () { return (yield* count()) <= 0; },
        }, 'Previous'),
        button({
          disabled: function* () {
            return (yield* count()) >= (yield* count()) - 1;
          },
        }, 'Next'),
      ]);
    `);

    expect(messages).toEqual([ARITHMETIC]);
  });

  it('allows event handlers and templates without interpolation', async () => {
    const messages = await lintFixture(`
      ${DECLARATIONS}
      declare function log(value: string): void;
      craftComponent('Demo', () =>
        button({
          click: function* () { log(\`at \${(yield* count()) + 1}\`); },
          onSaved: () => log('saved ' + 1),
          title: () => \`Static\`,
        }, () => \`Save\`),
      );
    `);

    expect(messages).toEqual([]);
  });

  it('allows technical identifiers', async () => {
    const properties = [
      'id',
      'for',
      'htmlFor',
      'name',
      'key',
      'href',
      'src',
      'class',
      'style',
      'data-row',
      'aria-labelledby',
      'aria-describedby',
      'aria-controls',
      'aria-owns',
      'aria-activedescendant',
    ];
    const messages = await lintFixture(`
      ${DECLARATIONS}
      craftComponent('Demo', () => [
        div({
          ${properties
            .map(
              (property) =>
                `'${property}': function* () { return \`row-\${yield* count()}\`; },`,
            )
            .join('\n')}
        }),
        div({
          class: {
            even: function* () { return ((yield* count()) % 2) === 0; },
          },
        }),
        a('photo').pipe(
          CraftRouterLink(function* () {
            return {
              viewTransition: { name: \`photo-\${yield* count()}\` },
            };
          }),
        ),
      ]);
    `);

    expect(messages).toEqual([]);
  });

  it('reports displayed properties and component inputs', async () => {
    const messages = await lintFixture(`
      ${DECLARATIONS}
      craftComponent('Demo', () => [
        img({
          'aria-label': function* () { return \`Row \${yield* count()}\`; },
          title: function* () { return \`Row \${yield* count()}\`; },
          alt: function* () { return \`Row \${yield* count()}\`; },
          placeholder: function* () { return \`Row \${yield* count()}\`; },
        }),
        Field({
          name: function* () { return \`Row \${yield* count()}\`; },
        }),
      ]);
    `);

    expect(messages).toEqual(Array(5).fill(COMPOSED));
  });

  it('allows arithmetic on the index of forNode only', async () => {
    const messages = await lintFixture(`
      ${DECLARATIONS}
      declare function forNode(
        source: unknown,
        options: unknown,
        row: (item: unknown, index: CraftValue<number>) => unknown,
      ): unknown;
      craftComponent('Demo', (inputs: { position: CraftValue<number> }) => [
        forNode(label, { track: (item) => item }, (item, index) => [
          p(function* () { return (yield* index()) + 1; }),
          p(function* () { return (yield* index()) * (yield* count()); }),
          p(function* () { return \`Row \${(yield* index()) + 1}\`; }),
        ]),
        p(function* () { return (yield* inputs.position()) + 1; }),
      ]);
    `);

    expect(messages).toEqual([ARITHMETIC, COMPOSED, ARITHMETIC]);
  });
  it('reads an identifier input of a component like an element identifier', async () => {
    const messages = await lintFixture(`${DECLARATIONS}
      declare function Field(inputs: unknown): unknown;

      craftComponent('Demo', () =>
        div([
          Field({ inputId: function* () { return \`row-\${yield* label()}\`; } }),
          Field({ id: function* () { return 'row-' + (yield* label()); } }),
          Field({ labelIds: function* () { return \`\${yield* label()}-label\`; } }),
          Field({ 'aria-describedby': function* () { return \`\${yield* label()}-hint\`; } }),
        ]),
      );
    `);

    expect(messages).toEqual([]);
  });

  it('still reports displayed text and calculations given to a component', async () => {
    const messages = await lintFixture(`${DECLARATIONS}
      declare function Field(inputs: unknown): unknown;

      craftComponent('Demo', () =>
        div([
          Field({ title: function* () { return \`Row \${yield* label()}\`; } }),
          Field({ name: function* () { return \`Row \${yield* label()}\`; } }),
          Field({ paid: function* () { return \`Row \${yield* label()}\`; } }),
          Field({ nextId: function* () { return (yield* count()) + 1; } }),
        ]),
      );
    `);

    expect(messages).toEqual([COMPOSED, COMPOSED, COMPOSED, ARITHMETIC]);
  });

});

const DECLARATIONS = `
      declare const YIELDABLE_VALUE: unique symbol;
      type CraftValue<T> = (() => Generator<never, T, never>) & {
        readonly [YIELDABLE_VALUE]: 'value';
      };
      declare const count: CraftValue<number>;
      declare const label: CraftValue<string>;
      declare function craftComponent(...args: unknown[]): unknown;
`;
const COMPOSED =
  'Do not compose text in a reactive Craft template binding. Expose the text, or its translation, through an insertion or service computed, then bind that value.';
const ARITHMETIC =
  'Do not calculate in a reactive Craft template binding. Expose the result through an insertion or service computed, then bind that value.';

async function lintFixture(source: string): Promise<string[]> {
  const directory = await mkdtemp(
    join(tmpdir(), 'require-reactive-template-bindings-rule-'),
  );
  tempDirectories.push(directory);
  await writeFile(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ES2022',
        module: 'preserve',
      },
      include: ['fixture.ts'],
    }),
  );
  await writeFile(join(directory, 'fixture.ts'), source);

  const linter = new RuleLinter({
    cwd: directory,
    plugins: { local: { rules: { rule: rule } } },
    rules: { 'local/rule': 'error' },
  });
  const [result] = linter.lintFiles(['fixture.ts']);
  return result.messages.map((message) => message.message);
}
