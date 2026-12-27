// The pages of `element.e2e.ts`: one per directive of `@craft-ts/browser/element`.
import { elementSize, focusOnMount } from '@craft-ts/browser/element';
import { craftSignal } from '@craft-ts/core';
import {
  craftComponent,
  div,
  input,
  p,
  provideCraftRootComponent,
} from '@craft-ts/component';

const Focus = craftComponent('BrowserFocus', function* () {
  return div([
    input({ id: 'other' }),
    div({ style: { height: '2000px' } }),
    input({ id: 'target' }).pipe(focusOnMount),
  ]);
});

const measured = craftSignal('none');
const width = craftSignal(100);

/** The handler widens what it measures: a feedback that must not loop. */
const Size = craftComponent('BrowserSize', function* () {
  return div([
    p({ id: 'measured' }, () => measured()),
    div({
      id: 'box',
      style: () => ({ width: `${width()}px`, height: '20px' }),
    }).pipe(
      elementSize({
        onElementSize: (size) => {
          measured.set(`${size.width}x${size.height}`);
          width.set(Math.min(size.width + 40, 260));
        },
      }),
    ),
  ]);
});

export const ELEMENT_CASES = {
  size: () => ({ providers: [provideCraftRootComponent(Size)] }),
  focus: () => ({ providers: [provideCraftRootComponent(Focus)] }),
} as const;
