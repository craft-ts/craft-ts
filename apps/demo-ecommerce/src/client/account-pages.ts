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
import { CraftRouterLink, craftComputed, craftService } from '@craft-ts/core';
import { LoginPanel, roleLabel } from './login-panel';
import { Session } from './shop-state';

const { LoginView } = craftService(
  { name: 'loginView', providedIn: 'function' },
  function* () {
    const session = yield* Session();
    yield* craftComputed('greeting', function* () {
      return `Bonjour ${(yield* session.currentSession())?.user.name ?? ''} !`;
    });
    yield* craftComputed('sessionSummary', function* () {
      const user = (yield* session.currentSession())?.user;
      return user
        ? `Session ouverte avec ${user.email} · ${roleLabel[user.role]}.`
        : '';
    });
  },
);

export const LoginPage = craftComponent('EcommerceLoginPage', function* () {
  const session = yield* Session();
  const view = yield* LoginView();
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
          heading({ class: 'page-title' }, view.greeting),
          p({ class: 'lead' }, view.sessionSummary),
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
