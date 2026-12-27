import type { AppSnapshotRegistry, SnapshotReport } from '@craft-ts/core';
import { ɵcraftValueService } from '@craft-ts/core/internal';
import {
  maskSnapshotForAi,
  type SendContextMaskOptions,
} from './send-context-mask';

/**
 * Reads app snapshot reports when the AI overlay prepares a payload.
 *
 * The overlay UI lives next to it in this package.
 */
export type SendContextToAiBuffer = {
  snapshot: () => SnapshotReport[];
};

const sendContextToAiBufferService = ɵcraftValueService(
  { name: 'SendContextToAiBuffer', providedIn: 'manuallyProvidedAtRoot' },
  (inputs: {
    $provided: SendContextToAiBuffer | (() => SendContextToAiBuffer);
  }) =>
    typeof inputs.$provided === 'function'
      ? inputs.$provided()
      : inputs.$provided,
) as unknown as {
  SendContextToAiBuffer: () => Generator<
    unknown,
    SendContextToAiBuffer,
    unknown
  >;
  provideSendContextToAiBuffer: (
    value: SendContextToAiBuffer | (() => SendContextToAiBuffer),
  ) => unknown;
  SEND_CONTEXT_TO_AI_BUFFER_META_DATA: { inject(): SendContextToAiBuffer };
};

export const SendContextToAiBuffer =
  sendContextToAiBufferService.SendContextToAiBuffer;
export const provideSendContextToAiBuffer = (
  value: SendContextToAiBuffer | (() => SendContextToAiBuffer),
): unknown => sendContextToAiBufferService.provideSendContextToAiBuffer(value);
export const ɵinjectSendContextToAiBuffer =
  (): SendContextToAiBuffer | null => {
    try {
      return sendContextToAiBufferService.SEND_CONTEXT_TO_AI_BUFFER_META_DATA.inject();
    } catch {
      return null;
    }
  };

export function createSendContextToAiBuffer(
  registry: AppSnapshotRegistry,
  options: SendContextMaskOptions = {},
): SendContextToAiBuffer {
  return {
    snapshot: () => maskSnapshotForAi(registry.snapshot(), options),
  };
}
