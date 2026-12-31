// @vitest-environment jsdom
import {
  CraftFieldDirective,
  craftService,
  insertForm,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  provideCraftFieldCheckboxControl,
  provideCraftFieldValueControl,
  state,
  withProviders,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { craftComponent } from './component';
import { button, div } from './hyperscript';
import { renderCraftComponent } from './testing';

const { Draft, provideDraft } = craftService(
  { name: 'Draft', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'draft',
      { first: 'a', agreed: false },
      insertForm(
        insertSelectFormTree('first', insertNoopTypingAnchor),
        insertSelectFormTree('agreed', insertNoopTypingAnchor),
      ),
    );
  },
);

const control = <Value>(initial: Value) => {
  let current = initial;
  return Object.assign(() => current, {
    set: (next: Value) => {
      current = next;
    },
  });
};

const parts = () => [
  button('first', { id: 'first', type: 'button' }, '1'),
  button('second', { id: 'second', type: 'button' }, '2'),
];

const TextBox = craftComponent('TextBox', () =>
  div({ id: 'box' }, parts()).pipe(
    CraftFieldDirective(Draft.draft.form.selectFirst),
  ),
).pipe(
  withProviders(() => [
    provideCraftFieldValueControl<string>(() => ({ value: control('') })),
  ]),
);

const TickBox = craftComponent('TickBox', () =>
  div({ id: 'box' }, parts()).pipe(
    CraftFieldDirective(Draft.draft.form.selectAgreed),
  ),
).pipe(
  withProviders(() => [
    provideCraftFieldCheckboxControl(() => ({ checked: control(false) })),
  ]),
);

describe('a custom control and the focus', () => {
  it.each([
    ['value', TextBox],
    ['checkbox', TickBox],
  ])('the %s control is touched once the focus leaves it', async (_, Box) => {
    const App = craftComponent('App', () =>
      div([Box({}), button('out', { id: 'out', type: 'button' }, 'out')]),
    ).pipe(withProviders(() => [provideDraft()]));
    const view = await renderCraftComponent(App);
    await view.flush();
    const element = view.element as HTMLElement;
    document.body.append(element);
    const at = (id: string) => element.querySelector<HTMLElement>(`#${id}`)!;

    at('first').focus();
    at('second').focus();
    await view.flush();
    expect(at('box').className).toContain('craft-untouched');

    at('out').focus();
    await view.flush();
    expect(at('box').className).toContain('craft-touched');

    element.remove();
  });
});
