// The pages of `element.e2e.ts`: one per directive of `@craft-ts/browser/element`.
import { focusOnMount } from '@craft-ts/browser/element';
import {
  craftComponent,
  div,
  input,
  provideCraftRootComponent,
} from '@craft-ts/component';

const Focus = craftComponent('BrowserFocus', function* () {
  return div([
    input({ id: 'other' }),
    div({ style: { height: '2000px' } }),
    input({ id: 'target' }).pipe(focusOnMount),
  ]);
});

export const ELEMENT_CASES = {
  focus: () => ({ providers: [provideCraftRootComponent(Focus)] }),
} as const;
