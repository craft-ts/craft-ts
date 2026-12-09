import {
  a,
  aside,
  craftComponent,
  forNode,
  header,
  heading,
  headingSection,
  ifNode,
  input,
  label,
  li,
  main,
  p,
  safeUrl,
  section,
  span,
  ul,
  withProviders,
} from '@craft-ts/component';
import { CraftFieldDirective } from '@craft-ts/core';
import { chat } from './chat.style';
import { ChatModel, provideChatModel } from './chat-model';
import { MessageForm } from './message-form';
import { MessageItem } from './message-item';

const SOURCE_URL =
  'https://github.com/effector/effector/tree/351d503b3461731c2eee7d8719d9925fbfd1ebe3/examples/react-and-ts';

const MAPPING = [
  {
    upstream: 'pageMounted → messagesLoadFx + sessionLoadFx',
    port: 'deux query chargées à la création de la page',
  },
  {
    upstream: '$messages.on(messageSendFx.doneData)',
    port: 'insertReactOnMutation(send, { update })',
  },
  {
    upstream: '$messages.on(messageDeleteFx.done)',
    port: 'insertReactOnMutation(remove, { update })',
  },
  {
    upstream: '$session ← sessionCreateFx / sessionDeleteFx',
    port: 'insertReactOnMutation(login | logout)',
  },
  {
    upstream: 'merge([enter, click]) + sample({ filter })',
    port: 'formulaire natif + insertFormSubmit(send)',
  },
  {
    upstream: '$messageText.on(fx) / sample(fx.fail)',
    port: 'insertStateReactOnMutation(send) : vidé au succès',
  },
  { upstream: 'messageSendFx.pending', port: 'send.isLoading' },
];

export const ChatPage = craftComponent('ChatPage', () =>
  main({ class: chat.root }, [
    header({ class: chat.masthead }, [
      p({ class: chat.eyebrow }, 'Avent CraftTS / 03'),
      p({ class: chat.eyebrow }, '09 déc. 2026'),
    ]),
    section({ class: chat.intro }, [
      p({ class: chat.accentLabel }, 'Effector → CraftTS'),
      heading({ class: chat.title }, 'Chat'),
      p(
        { class: chat.lede },
        'L’exemple « react-and-ts » d’Effector : historique et session persistés dans le localStorage, chaque effet attend une latence aléatoire, l’envoi et la suppression partent en parallèle de l’affichage et un envoi raté ne perd pas le texte.',
      ),
    ]),
    headingSection(
      section({ class: chat.workbench }, [
        section({ class: chat.chatPanel, 'aria-labelledby': 'chat-heading' }, [
          header({ class: chat.panelHeader }, [
            heading(
              { id: 'chat-heading', class: chat.panelTitle },
              'Historique',
            ),
            span(
              { class: chat.code, 'data-testid': 'message-count' },
              ChatModel.messages.countLabel,
            ),
          ]),
          ifNode('historyLoading', ChatModel.messages.isLoading, () =>
            p(
              { class: chat.hint, role: 'status' },
              'Chargement de l’historique…',
            ),
          ),
          ul(
            { class: chat.history, 'aria-label': 'Messages' },
            forNode(
              ChatModel.messages.rows,
              { track: (message) => message.id },
              (message) => MessageItem({ entry: message }),
            ),
          ),
          ifNode('deleteFailed', ChatModel.remove.hasException, () =>
            p(
              { class: chat.alert, role: 'alert' },
              'Suppression refusée : le stockage est plein.',
            ),
          ),
          ifNode('sendFailed', ChatModel.send.hasException, () =>
            p(
              { class: chat.alert, role: 'alert' },
              'Message non enregistré : le stockage est plein. Le texte est resté dans le champ.',
            ),
          ),
          MessageForm(),
        ]),
        aside(
          { class: chat.inspector, 'aria-labelledby': 'inspector-heading' },
          [
            p({ class: chat.accentLabel }, 'Amont → portage'),
            heading(
              { id: 'inspector-heading', class: chat.panelTitle },
              'Qui écrit quoi',
            ),
            ul(
              { class: chat.mapping },
              MAPPING.map(({ upstream, port }) =>
                li({ class: chat.mappingRow }, [
                  span({ class: chat.code }, upstream),
                  ' → ',
                  span({ class: chat.code }, port),
                ]),
              ),
            ),
            label({ class: chat.toggle, htmlFor: 'storage-full' }, [
              input('storageFull', {
                id: 'storage-full',
                type: 'checkbox',
              }).pipe(CraftFieldDirective(ChatModel.storageFull.form)),
              'Simuler un stockage plein (les écritures échouent)',
            ]),
            section({ class: chat.experiment }, [
              p({ class: chat.accentLabel }, 'À essayer'),
              p(
                { class: chat.copy },
                'Connectez-vous, envoyez deux messages puis rechargez la page : session et historique reviennent après la latence. Cochez « stockage plein » et envoyez : le texte reste dans le champ et rien n’est ajouté.',
              ),
            ]),
            a(
              'openUpstreamEffector',
              {
                class: chat.source,
                href: safeUrl(SOURCE_URL),
                'data-navigation': 'external',
              },
              'Exemple officiel Effector ↗',
            ),
          ],
        ),
      ]),
    ),
  ]),
).pipe(withProviders([provideChatModel()]));
