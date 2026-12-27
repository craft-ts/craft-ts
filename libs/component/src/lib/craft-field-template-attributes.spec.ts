// @vitest-environment jsdom
/**
 * A bound control keeps the state its template declares: `disabled`,
 * `readonly` and `required` hold when either side says so; `min`, `max`,
 * `pattern` and the lengths are the field's when it declares them.
 */
import {
  cMax,
  CraftFieldDirective,
  craftSignal,
  insertForm,
  insertFormAttributes,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  craftComponent,
  div,
  hydrateCraft,
  input,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { renderCraftComponent } from './testing';

let names = 0;

function screen() {
  const template = {
    disabled: craftSignal(true),
    readonly: craftSignal(true),
    required: craftSignal(true),
    max: craftSignal('500'),
  };
  const field = {
    disabled: craftSignal(false),
    max: craftSignal<number | undefined>(undefined),
  };
  const Screen = craftComponent(`TemplateAttributes${++names}`, function* () {
    const zoom = yield* state(
      'zoom',
      300,
      insertForm(
        insertFormAttributes(() => ({
          disable: () => field.disabled(),
          validators: [cMax({ max: () => field.max() })],
        })),
      ),
    );
    return div([
      input('level', {
        type: 'number',
        min: '0',
        max: template.max,
        disabled: template.disabled,
        readOnly: template.readonly,
        required: template.required,
      }).pipe(CraftFieldDirective(zoom.form)),
    ]);
  });
  return { Screen, template, field };
}

const stateOf = (control: HTMLInputElement) => [
  control.disabled,
  control.readOnly,
  control.required,
  control.getAttribute('min'),
  control.getAttribute('max'),
];

async function mount() {
  const made = screen();
  const view = await renderCraftComponent(made.Screen);
  return {
    ...made,
    ...view,
    control: view.nativeElement.querySelector('input')!,
  };
}

describe('the template attributes of a bound control', () => {
  it('stay when the field declares none', async () => {
    const view = await mount();
    expect(stateOf(view.control)).toEqual([true, true, true, '0', '500']);
    view.destroy();
  });

  it('keep min and max of a selected branch', async () => {
    const view = await renderCraftComponent(
      craftComponent('TemplateRange', function* () {
        const zoom = yield* state(
          'zoom',
          { level: 300 },
          insertForm(insertSelectFormTree('level', insertNoopTypingAnchor)),
        );
        return div([
          input('level', {
            type: 'range',
            min: '0',
            max: '500',
            disabled: true,
          }).pipe(CraftFieldDirective(zoom.form.selectLevel())),
        ]);
      }),
    );
    const control = view.nativeElement.querySelector('input')!;
    expect([control.min, control.max, control.disabled]).toEqual([
      '0',
      '500',
      true,
    ]);
    view.destroy();
  });

  it('are added to what the field says, and come back when it stops', async () => {
    const view = await mount();
    view.template.disabled.set(false);
    view.field.disabled.set(true);
    view.field.max.set(400);
    await view.flush();
    expect(view.control.disabled).toBe(true);
    expect(view.control.getAttribute('max')).toBe('400');

    view.field.disabled.set(false);
    view.field.max.set(undefined);
    await view.flush();
    expect(view.control.disabled).toBe(false);
    expect(view.control.getAttribute('max')).toBe('500');
    view.destroy();
  });

  it('may change while the field imposes its own', async () => {
    const view = await mount();
    view.field.disabled.set(true);
    view.field.max.set(400);
    await view.flush();
    view.template.disabled.set(false);
    view.template.max.set('900');
    await view.flush();
    expect(view.control.disabled).toBe(true);
    expect(view.control.getAttribute('max')).toBe('400');

    view.field.disabled.set(false);
    view.field.max.set(undefined);
    await view.flush();
    expect(view.control.disabled).toBe(false);
    expect(view.control.getAttribute('max')).toBe('900');
    view.destroy();
  });

  it.each([
    ['the template', true, false],
    ['the field', false, true],
  ])(
    'hydrate when %s disabled the control',
    async (_who, byTemplate, byField) => {
      const made = screen();
      made.template.disabled.set(byTemplate);
      made.field.disabled.set(byField);
      const config = { providers: [provideCraftRootComponent(made.Screen)] };
      const { html } = await renderCraft({ config });
      const page = new DOMParser().parseFromString(html, 'text/html');
      document.head.innerHTML = page.head.innerHTML;
      document.body.innerHTML = page.body.innerHTML;
      const served = document.querySelector('input')!;
      expect(served.disabled).toBe(true);

      const app = hydrateCraft({ config });
      await app.ready;
      const control = document.querySelector('input')!;
      expect(control).toBe(served);
      expect(stateOf(control)).toEqual([true, true, true, '0', '500']);

      made.template.disabled.set(false);
      made.field.disabled.set(false);
      await new Promise((resolve) => setTimeout(resolve));
      expect(control.disabled).toBe(false);
      app.destroy();
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    },
  );
});
