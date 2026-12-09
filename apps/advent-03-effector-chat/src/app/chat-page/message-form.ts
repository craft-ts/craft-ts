import {
  button,
  craftComponent,
  div,
  form,
  heading,
  ifNode,
  input,
  p,
} from '@craft-ts/component';
import { CraftFieldDirective } from '@craft-ts/core';
import { chat } from './chat.style';
import { ChatModel } from './chat-model';

/**
 * Upstream `MessageForm`: `isLogged ? <SendMessage /> : <LoginForm />`.
 *
 * Effector merges `messageEnterPressed` and `messageSendClicked` into one
 * `messageSend` event; a native form already does that — Enter in the field
 * and the submit button both submit it.
 */
export const MessageForm = craftComponent('MessageForm', () =>
  ifNode(
    'loggedIn',
    ChatModel.session.loggedIn,
    () =>
      form(
        'sendMessage',
        {
          class: chat.composer,
          *submit(event) {
            event.preventDefault();
            yield* ChatModel.composer.form.submit();
          },
        },
        [
          heading(
            { class: chat.composerName, 'data-testid': 'user-name' },
            ChatModel.session.userName,
          ),
          input('messageText', {
            class: chat.chatInput,
            type: 'text',
            placeholder: 'Écrivez un message…',
            'aria-label': 'Message',
            readOnly: ChatModel.send.isLoading,
          }).pipe(CraftFieldDirective(ChatModel.composer.form)),
          button(
            'sendMessage',
            {
              type: 'submit',
              class: chat.control,
              disabled: ChatModel.send.isLoading,
            },
            ChatModel.send.buttonLabel,
          ),
          button(
            'logout',
            {
              type: 'button',
              class: chat.control,
              disabled: ChatModel.logout.isLoading,
              *click() {
                yield* ChatModel.logout.mutate('logout');
              },
            },
            'Se déconnecter',
          ),
        ],
      ),
    () =>
      div({ class: chat.composer }, [
        p(
          { class: chat.copy },
          'Connectez-vous pour pouvoir envoyer des messages.',
        ),
        button(
          'login',
          {
            type: 'button',
            class: chat.control,
            *click() {
              yield* ChatModel.login.mutate('login');
            },
          },
          'Se connecter avec un utilisateur au hasard',
        ),
      ]),
  ),
);
