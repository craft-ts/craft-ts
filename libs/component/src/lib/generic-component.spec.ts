// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  craftComputed,
  craftService,
  craftSignal,
  type CraftServiceInput,
} from '@craft-ts/core';
import { craftComponent, div, forNode, li, p, ul, type Input } from '../index';
import { callProps, craftGenericComponent } from './generic-component';
import { renderCraftComponent } from './testing';
import { CRAFT_COMPONENT } from './types';

interface User {
  readonly id: string;
  readonly name: string;
}

describe('craftGenericComponent', () => {
  it('renders a direct template and follows its inputs', async () => {
    const Table = craftGenericComponent(
      'Table',
      <T extends { readonly id: string }>(inputs: {
        readonly rows: Input<readonly T[]>;
        readonly label: Input<(row: T) => string>;
      }) =>
        ul(
          forNode(inputs.rows, { track: (row) => row.id }, (row) =>
            li(function* () {
              return (yield* inputs.label())(yield* row());
            }),
          ),
        ),
      callProps,
    );
    const rows = craftSignal<readonly User[]>([{ id: 'a', name: 'Ada' }]);
    const Host = craftComponent('TableHost', () =>
      Table({
        rows: function* () {
          return rows();
        },
        label: function* () {
          return (row) => row.name;
        },
      }),
    );
    const { element, flush } = await renderCraftComponent(Host);
    expect(element.textContent).toBe('Ada');

    rows.set([
      { id: 'a', name: 'Ada' },
      { id: 'b', name: 'Bob' },
    ]);
    await flush();
    expect(
      [...element.querySelectorAll('li')].map((item) => item.textContent),
    ).toEqual(['Ada', 'Bob']);
  });

  it('builds the declared providers once per instance, from the inputs', async () => {
    let built = 0;
    const { Labels, provideLabels } = craftService(
      { name: 'Labels', providedIn: 'toProvide' },
      function* (inputs: { $provided: { prefix: CraftServiceInput<string> } }) {
        built += 1;
        yield* craftComputed('title', function* () {
          return `${yield* inputs.$provided.prefix()}!`;
        });
      },
    );
    const Titled = craftGenericComponent(
      'Titled',
      function* <T>(_inputs: {
        readonly value: Input<T>;
        readonly prefix: Input<string>;
      }) {
        const labels = yield* Labels();
        return p(labels.title);
      },
      callProps,
      { providers: ({ prefix }) => [provideLabels({ prefix })] },
    );
    const titled = (value: number, prefix: string) =>
      Titled({
        value: function* () {
          return value;
        },
        prefix: function* () {
          return prefix;
        },
      });
    const Host = craftComponent('TitledHost', () =>
      div([titled(1, 'one'), titled(2, 'two')]),
    );
    const { element } = await renderCraftComponent(Host);
    expect(
      [...element.querySelectorAll('p')].map((item) => item.textContent),
    ).toEqual(['one!', 'two!']);
    expect(built).toBe(2);
  });

  it('keeps its name on the node: rendering, replay and devtools read it there', () => {
    const One = craftGenericComponent(
      'One',
      <T>(_inputs: { readonly value: Input<T> }) => p('one'),
      callProps,
    );
    const node = One({
      value: function* () {
        return 1;
      },
    });
    expect(node.component[CRAFT_COMPONENT].name).toBe('One');
  });
});
