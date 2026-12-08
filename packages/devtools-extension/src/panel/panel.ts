import type { PanelInbound, PanelMessage } from '../shared/protocol';
import type { PanelConnectionStatus } from './connection';
import {
  initialPanelState,
  reducePanel,
  type PanelAction,
  type PanelState,
} from './model';
import { mountPanel } from './view';

export type PanelHandlers = Readonly<{
  onMessage: (message: PanelInbound) => void;
  onStatus: (status: PanelConnectionStatus) => void;
}>;

export type PanelLink = Readonly<{
  send(message: PanelMessage): void;
  close(): void;
}>;

/**
 * Wires the view to a connection: every message and every user action goes
 * through `reducePanel`, then the view redraws once per animation frame.
 */
export function startPanel(
  root: HTMLElement,
  open: (handlers: PanelHandlers) => PanelLink,
  schedule: (render: () => void) => void = (render) =>
    requestAnimationFrame(render),
): { state(): PanelState; close(): void } {
  let state = initialPanelState;
  let pending = false;
  const render = () => {
    pending = false;
    view.update(state);
  };
  const dispatch = (action: PanelAction) => {
    state = reducePanel(state, action);
    if (pending) return;
    pending = true;
    schedule(render);
  };
  const view = mountPanel(root, dispatch);
  view.update(state);
  const link = open({
    onMessage: (message) => dispatch({ type: 'inbound', message }),
    onStatus: (status) => dispatch({ type: 'connection', status }),
  });
  return {
    state: () => state,
    close: () => link.close(),
  };
}
