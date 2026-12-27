// The pages of `element.e2e.ts`: one per directive of `@craft-ts/browser/element`.
import {
  dismissable,
  elementSize,
  elementVisibility,
  focusOnMount,
  reachEnd,
} from '@craft-ts/browser/element';
import { craftComputed, craftSignal } from '@craft-ts/core';
import {
  button,
  craftComponent,
  div,
  forNode,
  h,
  ifNode,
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

const rows = craftSignal<readonly number[]>([1, 2]);
const loading = craftSignal(false);
const calls = craftSignal(0);

/**
 * A list still too short after one load. The test ends each load, so it
 * can see that nothing else starts meanwhile.
 */
const ReachEnd = craftComponent('BrowserReachEnd', function* () {
  return div([
    p({ id: 'calls' }, () => String(calls())),
    button(
      {
        id: 'arrive',
        click: () => {
          rows.set([...rows(), ...rows().map((row) => row + rows().length)]);
          loading.set(false);
        },
      },
      'arrive',
    ),
    div({ id: 'scroller', style: { height: '200px', overflow: 'auto' } }, [
      forNode(rows, { track: (row) => row }, () =>
        div({ class: 'row', style: { height: '30px' } }),
      ),
      div({ style: { height: '1px' } }).pipe(
        reachEnd({
          rootSelector: '#scroller',
          reachEndEnabled: () => !loading() && rows().length < 40,
          onReachEnd: () => {
            loading.set(true);
            calls.set(calls() + 1);
          },
        }),
      ),
    ]),
  ]);
});

const menu = craftSignal(true);
const submenu = craftSignal(true);
const items = craftSignal<readonly string[]>(['remove']);

const Dismiss = craftComponent('BrowserDismiss', function* () {
  const menuOpen = yield* craftComputed('menuOpen', () => menu());
  const submenuOpen = yield* craftComputed('submenuOpen', () => submenu());
  const box = { width: '240px', height: '120px' };
  return div([
    button({ id: 'outside' }, 'outside'),
    h('iframe', {
      id: 'frame',
      src: '/case/size',
      style: { display: 'block', height: '80px' },
    }),
    p({ id: 'state' }, () => `${menu()} ${submenu()}`),
    ifNode(
      menuOpen,
      () =>
        div({ id: 'menu', style: box }, [
          // Removes itself as soon as it is pressed.
          forNode(items, { track: (item) => item }, () =>
            button(
              { id: 'item', pointerdown: () => items.set([]) },
              'remove me',
            ),
          ),
          ifNode(
            submenuOpen,
            () =>
              div({ id: 'submenu' }, 'submenu').pipe(
                dismissable({ onDismiss: () => submenu.set(false) }),
              ),
            () => p('no submenu'),
          ),
        ]).pipe(dismissable({ onDismiss: () => menu.set(false) })),
      () => p('closed'),
    ),
  ]);
});

export const ELEMENT_CASES = {
  dismiss: () => ({ providers: [provideCraftRootComponent(Dismiss)] }),
  reachEnd: () => ({ providers: [provideCraftRootComponent(ReachEnd)] }),
  visibility: () => ({
    providers: [provideCraftRootComponent(Visibility)],
  }),
  size: () => ({ providers: [provideCraftRootComponent(Size)] }),
  focus: () => ({ providers: [provideCraftRootComponent(Focus)] }),
} as const;
