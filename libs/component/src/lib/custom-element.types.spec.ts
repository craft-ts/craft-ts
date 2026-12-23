// @vitest-environment jsdom
import {
  craftComputed,
  craftMethod,
  craftService,
  emitOutput,
  type ComponentDepsOf,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  button,
  craftComponent,
  customElement,
  div,
  p,
  type Input,
  type Output,
} from '../index';
import { renderCraftComponent } from './testing';

const { Label, provideLabel } = craftService(
  { name: 'Label', providedIn: 'toProvide' },
  function* () {
    yield* craftComputed('text', function* () {
      return 'label';
    });
    yield* craftMethod('save', function* (value: string) {
      saved.push(value);
    });
  },
);
const saved: string[] = [];

const InDiv = craftComponent('LabelInDiv', () => div([p([Label.text])]));
const InCustomElement = craftComponent('LabelInCustomElement', () =>
  customElement('app-label', [p([Label.text])]),
);

const Row = craftComponent(
  'OptionalOutputRow',
  (inputs: { value: Input<string>; pick?: Output<(value: string) => void> }) =>
    button(
      {
        type: 'button',
        *click() {
          yield* emitOutput(inputs.pick, yield* inputs.value());
        },
      },
      inputs.value,
    ),
);

describe('customElement', () => {
  it('carries the dependencies of its children, like an element helper', () => {
    expectTypeOf<ComponentDepsOf<typeof InCustomElement>>().toEqualTypeOf<
      ComponentDepsOf<typeof InDiv>
    >();
    expectTypeOf<
      keyof ComponentDepsOf<typeof InCustomElement>
    >().not.toBeNever();
  });

  it('accepts a component whose output is optional, and runs a craftMethod passed to it', async () => {
    const value = function* () {
      return 'a';
    };
    const Page = craftComponent('OptionalOutputPage', () =>
      customElement('app-page', [
        Row({ value }),
        Row({
          value,
          pick: function* (picked: string) {
            yield* Label.save(picked);
          },
        }),
      ]),
    );
    const rendered = await renderCraftComponent(Page, {
      providers: [provideLabel()],
    } as never);
    saved.length = 0;

    for (const element of rendered.element.querySelectorAll('button'))
      element.click();
    await rendered.flush();

    expect(saved).toEqual(['a']);
    rendered.destroy();
  });
});
