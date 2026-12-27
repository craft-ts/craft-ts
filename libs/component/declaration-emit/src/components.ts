// oxlint-disable-next-line @nx/enforce-module-boundaries -- this fixture stands for a library built on Craft, so it imports the package, not its sources.
import {
  button,
  craftComponent,
  div,
  sealComponent,
  span,
  type Input,
  type Output,
} from '@craft-ts/component';
import { ThemeView } from './theme.ts';
import { emitOutput } from '@craft-ts/core';

export interface ThemeToggleInput {
  readonly label: Input<string>;
  readonly disabled: Input<boolean>;
  readonly toggled: Output<(next: 'light' | 'dark') => void>;
}

/** A component that consumes a service and has inputs and an output. */
export const ThemeToggle = craftComponent(
  'ThemeToggle',
  function* (props: ThemeToggleInput) {
    const view = yield* ThemeView();
    const label = yield* props.label();
    return button('themeToggle', {
      type: 'button',
      'aria-label': label,
      disabled: function* () {
        return yield* props.disabled();
      },
      *click() {
        view.toggle();
        yield* emitOutput(props.toggled, yield* view.mode());
      },
    });
  },
);

/** The same component, sealed at the public boundary. */
export const SealedThemeToggle = sealComponent(ThemeToggle);

/** A sealed component without any service. */
export const Badge = sealComponent(
  craftComponent('Badge', (props: { readonly text: Input<string> }) =>
    div([span(props.text)]),
  ),
);
