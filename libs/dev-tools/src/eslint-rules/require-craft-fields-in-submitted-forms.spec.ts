import { createRequire } from 'node:module';
import { Linter } from 'eslint';
import { parser } from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const ruleId = 'craft-ts/require-craft-fields-in-submitted-forms';
const imports = `
import { form as craftForm, input, textarea, div } from '@craft-ts/component';
import { CraftFieldDirective as bindField } from '@craft-ts/core';`;
const handler = `*submit(event) { event.preventDefault(); yield* View.save(); }`;
const manual = `input('name', { type: 'text', value: View.draft, *input(event) {
  yield* View.editDraft(event.target.value);
}})`;
const wrapped = (field: string, submit = handler) =>
  `craftForm('rename', { ${submit} }, [div({}, [${field}])]);`;
function lint(code: string) {
  const linter = new Linter();
  const messages = linter.verify(
    imports + code,
    {
      files: ['**/*.ts'],
      languageOptions: { parser },
      plugins: { 'craft-ts': plugin },
      rules: { [ruleId]: plugin.configs.recommended.rules[ruleId] },
    },
    { filename: 'fixture.ts' },
  );
  expect(messages.every(({ fatal }) => !fatal)).toBe(true);
  return messages;
}

describe(ruleId, () => {
  it.each([
    wrapped(manual),
    wrapped(`textarea({ value: View.draft, *input(event) {
      yield* View.editDraft({ value: event.currentTarget.value });
    }})`),
    wrapped(`input({ *value() { return yield* View.draft(); }, *input(e) {
      yield* View.editDraft({ value: e.target.value });
    }})`),
  ])('reports a handwritten binding in a locally submitted form', (code) => {
    const messages = lint(code);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId,
      messageId: 'manualField',
      severity: 2,
    });
    expect(messages[0].fix).toBeUndefined();
  });

  it.each([
    manual,
    wrapped(`input({ type: 'text' }).pipe(bindField(View.draft.form))`),
    wrapped(`${manual}.pipe(other()).pipe(bindField(View.draft.form))`),
    wrapped(manual.replace("type: 'text'", "type: 'text', readonly: true")),
    wrapped(manual.replace("type: 'text'", "type: 'checkbox'")),
    wrapped(manual, "action: '/external'"),
    wrapped(manual, 'submit: importedSubmit'),
    wrapped(manual, '*submit(event) { yield* View.save(); }'),
    wrapped(manual.replace('event.target.value', 'otherEvent.target.value')),
    `function example(craftForm, input) { ${wrapped(manual)} }`,
    wrapped(`craftForm('nested', { action: '/third-party' }, [${manual}])`),
    wrapped(manual.replace("type: 'text'", "...inputProps, type: 'text'")),
  ])('leaves other cases alone', (code) => {
    expect(lint(code)).toEqual([]);
  });
});
