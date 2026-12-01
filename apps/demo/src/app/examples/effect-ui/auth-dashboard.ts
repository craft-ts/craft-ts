/** Effect UI "Auth", the dashboard: reachable only with a session. */
import {
  a,
  craftComponent, withProviders,
  heading,
  p,
  section,
} from '@craft-ts/component';
import { craftComputed, craftService, CraftRouterLink } from '@craft-ts/core';
import { example } from '../shared/example.style';
import { EffectAuthSession } from './auth-session';

export const { EffectAuthDashboardView, provideEffectAuthDashboardView } =
  craftService(
    { name: 'effectAuthDashboardView', providedIn: 'toProvide' },
    function* () {
      const { session } = yield* EffectAuthSession();
      yield* craftComputed('greeting', function* () {
        const current = yield* session();
        return current ? `Signed in as ${current.email}` : '';
      });
    },
  );

const EffectAuthDashboard = craftComponent(
  'EffectAuthDashboard',
  () =>
    section({ class: example.card, 'data-testid': 'effect-auth-dashboard' }, [
      heading({ class: example.title }, 'Dashboard'),
      p({ class: example.text }, EffectAuthDashboardView.greeting),
      a('go-settings', { href: '/effect-ui/auth/settings' }, 'Settings').pipe(
        CraftRouterLink(function* () {
          return { to: 'effect-ui/auth/settings' };
        }),
      ),
    ]),
).pipe(withProviders([provideEffectAuthDashboardView()]));

export default EffectAuthDashboard;
