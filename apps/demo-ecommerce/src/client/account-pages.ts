import {
  a,
  button,
  craftComponent,
  div,
  heading,
  headingSection,
  ifNode,
  main,
  p,
  span,
} from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { LoginPanel, roleLabel } from './login-panel';
import { Session } from './shop-state';

export const LoginPage = craftComponent('EcommerceLoginPage', function* () {
  const session = yield* Session();
  return main([
    ifNode(
      'signed-in',
      function* () {
        return (yield* session.currentSession()) !== undefined;
      },
      () =>
        div({ class: 'empty-state' }, [
          span(
            { class: 'avatar', 'data-size': 'hero', 'aria-hidden': 'true' },
            function* () {
              return (
                (yield* session.currentSession())?.user.name.slice(0, 1) ?? ''
              );
            },
          ),
          heading({ class: 'page-title' }, function* () {
            return `Bonjour ${(yield* session.currentSession())?.user.name ?? ''} !`;
          }),
          p({ class: 'lead' }, function* () {
            const user = (yield* session.currentSession())?.user;
            return user
              ? `Session ouverte avec ${user.email} · ${roleLabel[user.role]}.`
              : '';
          }),
          div({ class: 'hero-actions center' }, [
            ifNode(
              'can-admin',
              function* () {
                return yield* session.isStaff();
              },
              () =>
                a(
                  'go-admin',
                  { class: 'button' },
                  'Ouvrir l’administration →',
                ).pipe(CraftRouterLink({ to: 'admin' })),
            ),
            a(
              'go-shop',
              { class: 'button button-soft' },
              'Aller à la boutique',
            ).pipe(CraftRouterLink({ to: 'catalogue' })),
            button(
              'sign-out',
              {
                type: 'button',
                class: 'text-link',
                *click() {
                  const current = yield* session.currentSession();
                  if (current)
                    yield* session.signOutProcess.mutate(current.token);
                },
              },
              'Se déconnecter',
            ),
          ]),
        ]),
      () =>
        div([
          span({ class: 'eyebrow' }, 'Espace équipe'),
          heading({ class: 'page-title' }, 'Connexion'),
          p(
            { class: 'subtitle' },
            'Trois comptes de démonstration sont prêts, un par rôle. Les droits sont contrôlés côté serveur, à chaque action.',
          ),
          headingSection(LoginPanel()),
        ]),
    ),
  ]);
});
