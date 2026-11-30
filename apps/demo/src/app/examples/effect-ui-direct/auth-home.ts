/** Effect UI "Auth", the public home page: it works with or without a session. */
import { a, craftComponent, heading, p, section } from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { example } from '../shared/example.style';

const DirectAuthHome = craftComponent('DirectAuthHome', {}, () =>
  section({ class: example.card, 'data-testid': 'direct-auth-home' }, [
    heading({ class: example.title }, 'Auth'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'A public page. The dashboard and the settings need a session: without one, the route sends you to the sign-in page.',
    ),
    a('direct-go-login', { href: '/effect-ui-direct/auth/login' }, 'Sign in').pipe(
      CraftRouterLink(function* () {
        return { to: 'effect-ui-direct/auth/login' };
      }),
    ),
    a('direct-go-dashboard', { href: '/effect-ui-direct/auth/dashboard' }, 'Dashboard').pipe(
      CraftRouterLink(function* () {
        return { to: 'effect-ui-direct/auth/dashboard' };
      }),
    ),
  ]),
);

export default DirectAuthHome;
