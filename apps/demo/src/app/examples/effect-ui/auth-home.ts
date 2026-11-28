/** Effect UI "Auth", the public home page: it works with or without a session. */
import { a, craftComponent, heading, p, section } from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { example } from '../shared/example.style';

const EffectAuthHome = craftComponent('EffectAuthHome', {}, () =>
  section({ class: example.card, 'data-testid': 'effect-auth-home' }, [
    heading({ class: example.title }, 'Auth'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'A public page. The dashboard and the settings need a session: without one, the route sends you to the sign-in page.',
    ),
    a('go-login', { href: '/effect-ui/auth/login' }, 'Sign in').pipe(
      CraftRouterLink(function* () {
        return { to: 'effect-ui/auth/login' };
      }),
    ),
    a('go-dashboard', { href: '/effect-ui/auth/dashboard' }, 'Dashboard').pipe(
      CraftRouterLink(function* () {
        return { to: 'effect-ui/auth/dashboard' };
      }),
    ),
  ]),
);

export default EffectAuthHome;
