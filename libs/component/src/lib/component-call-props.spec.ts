// @vitest-environment jsdom
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { button, craftComponent, div, h, span, type Input } from '../index';
import { renderCraftComponent } from './testing';

async function render(component: unknown) {
  const view = await renderCraftComponent(component as never);
  await view.flush();
  return view;
}

afterEach(() => vi.restoreAllMocks());

describe('a prop on a component call that nothing reads', () => {
  it('is reported in development, once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const Button = craftComponent('UnreadButton', () =>
      button('root', { type: 'button' }, 'ok'),
    );
    await render(
      craftComponent('UnreadHost', () =>
        div([
          Button({ popovertarget: 'menu', type: 'submit' }),
          Button({ popovertarget: 'menu' }),
        ]),
      ),
    );

    const messages = warn.mock.calls.map(([message]) => String(message));
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('"popovertarget" passed to UnreadButton');
    expect(messages[1]).toContain('"type" passed to UnreadButton');
  });

  it('says nothing about read inputs, host properties or absent values', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const Read = craftComponent(
      'ReadInputs',
      ({ label, hint }: { label: Input<string>; hint?: Input<string> }) =>
        div([
          span('text', {}, function* () {
            return yield* label();
          }),
          hint ? span('hint', {}, 'hint') : null,
        ]),
    );
    const Forwarding = craftComponent(
      'ForwardingInputs',
      (inputs: { label: Input<string> }) => Read({ ...inputs }),
    );
    await render(
      craftComponent('ReadHost', () =>
        div([
          Forwarding({
            label: function* () {
              return 'a';
            },
            class: 'wide',
            'data-id': '1',
          }),
          Read({
            label: function* () {
              return 'b';
            },
            hint: undefined,
          }),
        ]),
      ),
    );

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('attrs', () => {
  it('takes a reader', async () => {
    const view = await render(
      craftComponent('AttrsReader', () =>
        div([
          h('button', {
            attrs: {
              popovertarget: function* () {
                return 'menu';
              },
              title: () => 'Open',
            },
          }),
        ]),
      ),
    );
    const root = view.nativeElement.querySelector('button')!;

    expect(root.getAttribute('popovertarget')).toBe('menu');
    expect(root.getAttribute('title')).toBe('Open');
    expectTypeOf(root).toEqualTypeOf<HTMLButtonElement>();
  });
});
