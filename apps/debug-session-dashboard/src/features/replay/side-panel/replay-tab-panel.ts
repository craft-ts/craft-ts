import {
  craftComponent,
  div,
  renderContent,
  type ContentSlot,
  type Input,
} from '@craft-ts/component';
import type { SideTab } from '../../../shared/state/replay-state';
import { ui } from '../../../shared/ui/dashboard.style';

/** The view of the panel that one tab shows; the others stay built, hidden. */
export const ReplayTabPanel = craftComponent(
  'ReplayTabPanel',
  (inputs: {
    readonly tab: Input<SideTab>;
    readonly label: Input<string>;
    readonly closed: Input<boolean>;
    readonly body: ContentSlot;
  }) =>
    div(
      {
        class: ui.sidePanelBody,
        role: 'region',
        'aria-label': inputs.label,
        'data-side-tab': inputs.tab,
        hidden: inputs.closed,
      },
      renderContent(inputs.body),
    ),
);
