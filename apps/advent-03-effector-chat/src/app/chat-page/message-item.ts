import {
  article,
  button,
  craftComponent,
  div,
  heading,
  li,
  p,
  type Input,
} from '@craft-ts/component';
import type { MessageView } from './chat';
import { chat } from './chat.style';
import { ChatModel } from './chat-model';

/** Upstream `useList(model.$messages, { keys: [messageDeleting], fn })`. */
export const MessageItem = craftComponent(
  'MessageItem',
  (props: { readonly entry: Input<MessageView> }) =>
    li(
      {
        *'data-message'() {
          return (yield* props.entry()).id;
        },
      },
      article(
        {
          class: chat.message,
          *'data-messageMine'() {
            return (yield* props.entry()).mineAxis;
          },
        },
        [
          heading({ class: chat.messageFrom }, function* () {
            return (yield* props.entry()).from;
          }),
          p({ class: chat.messageText }, function* () {
            return (yield* props.entry()).text;
          }),
          div({ class: chat.messageControls }, [
            button(
              'deleteMessage',
              {
                type: 'button',
                class: chat.dangerControl,
                disabled: ChatModel.remove.isLoading,
                *'aria-label'() {
                  return (yield* props.entry()).deleteAriaLabel;
                },
                *click() {
                  yield* ChatModel.remove.mutate((yield* props.entry()).id);
                },
              },
              function* () {
                return (yield* props.entry()).deleteLabel;
              },
            ),
          ]),
        ],
      ),
    ),
);
