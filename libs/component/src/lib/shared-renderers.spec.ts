// @vitest-environment jsdom
import {
  craftComputed,
  craftService,
  deepYieldable,
  withProviders,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  content,
  craftComponent,
  div,
  forNode,
  li,
  p,
  renderContent,
  ul,
  type ContentSlot,
} from '../index';
import { renderCraftComponent } from './testing';

const { Rows, provideRows } = craftService(
  { name: 'Rows', providedIn: 'toProvide' },
  function* () {
    yield* craftComputed('all', function* () {
      return [
        { id: 'a', lines: ['a1', 'a2'] },
        { id: 'b', lines: ['b1'] },
      ];
    });
  },
);

const Card = craftComponent(
  'SharedContentCard',
  (inputs: { body: ContentSlot }) => div([renderContent('body', inputs.body)]),
);
const shared = () => [p(['shared'])];

describe('nested and shared renderers', () => {
  it('renders the items of a list projected by deepYieldable', async () => {
    const Page = craftComponent('NestedDeepLists', () =>
      ul([
        forNode(deepYieldable(Rows.all), { track: (row) => row.id }, (row) => [
          li([
            forNode(row.lines, { track: (line) => line }, (line) => [
              p([line]),
            ]),
          ]),
        ]),
      ]),
    ).pipe(withProviders(() => [provideRows()]));
    const view = await renderCraftComponent(Page);
    expect(
      [...view.element.querySelectorAll('p')].map((item) => item.textContent),
    ).toEqual(['a1', 'a2', 'b1']);
    view.destroy();
  });

  it('accepts the same renderer in several content() declarations', async () => {
    // Each host declares the content in its own render context.
    const Host = craftComponent('SharedContentHost', () =>
      Card({ body: content(shared) }),
    );
    const Page = craftComponent('SharedContentPage', () =>
      div([Host({}), Host({})]),
    );
    const view = await renderCraftComponent(Page);
    expect(view.element.querySelectorAll('p')).toHaveLength(2);
    view.destroy();
  });
});
