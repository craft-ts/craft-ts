import { i18n } from '../shared/util/catalog';
import { craftComponent, type Output } from '@craft-ts/component';
import { AiSendContextLauncher } from '@craft-ts/ai';
import { AiChatBridge } from './replay-ai-bridge.service';
import { ReplayState } from '../shared/state/replay-state';
import { craftUse, emitOutput } from '@craft-ts/core';

/**
 * The assistant chat opens from the same floating Report button on every
 * dashboard page, including the replay.
 */
/** Provided in place of the default launcher (`provideSendContextLauncherComponent`). */
export const AiChatLauncherBridge = craftComponent(
  'AiChatLauncherBridge',
  // The launcher is mounted once per opening of the chat, and that mount is the
  // only moment it hands its `onOpen` over: it is a registration, not a render.
  function* (inputs: { readonly onOpen: Output<() => void> }) {
    // The page this hides on is dashboard state: built before the first read,
    // or the read would see the starting value and never follow it.
    yield* ReplayState();
    yield* (yield* AiChatBridge()).register(() =>
      craftUse(emitOutput(inputs.onOpen)),
    );
    return AiSendContextLauncher({
      onOpen: inputs.onOpen,
      label: i18n.t('aiLauncherLabel'),
    });
  },
);
