// The pages of `element.e2e.ts`: one per directive of `@craft-ts/browser/element`.
import {
  elementSize,
  elementVisibility,
  focusOnMount,
} from '@craft-ts/browser/element';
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

const seen = craftSignal('none');

/** A sentinel below the fold of its own scroll box. */
const Visibility = craftComponent('BrowserVisibility', function* () {
  return div([
    p({ id: 'seen' }, () => seen()),
    div(
      { id: 'scroller', style: { height: '100px', overflow: 'auto' } },
      div({ style: { height: '600px', position: 'relative' } }, [
        div({ style: { height: '300px' } }),
        div({ id: 'sentinel', style: { height: '20px' } }).pipe(
          elementVisibility({
            rootSelector: '#scroller',
            onElementVisibility: ({ isVisible }) => seen.set(String(isVisible)),
          }),
        ),
      ]),
    ),
  ]);
});

export const ELEMENT_CASES = {
  visibility: () => ({
    providers: [provideCraftRootComponent(Visibility)],
  }),
  size: () => ({ providers: [provideCraftRootComponent(Size)] }),
  focus: () => ({ providers: [provideCraftRootComponent(Focus)] }),
} as const;
