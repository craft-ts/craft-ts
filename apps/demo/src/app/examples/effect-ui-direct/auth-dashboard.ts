/** Effect UI "Auth", the dashboard: reachable only with a session. */
import {
  a,
  craftComponent,
  heading,
  p,
  section,
} from '@craft-ts/component';
import { craftComputed, craftService, CraftRouterLink } from '@craft-ts/core';
import { example } from '../shared/example.style';
import { DirectAuthSession } from './auth-session';

export const { DirectAuthDashboardView, provideDirectAuthDashboardView } =
  craftService(
    { name: 'directAuthDashboardView', providedIn: 'toProvide' },
    function* () {
      const { session } = yield* DirectAuthSession();
      yield* craftComputed('greeting', function* () {
        const current = yield* session.value();
        return current ? `Signed in as ${current.email}` : '';
      });
    },
  );

const DirectAuthDashboard = craftComponent(
  'DirectAuthDashboard',
  { providers: [provideDirectAuthDashboardView()] },
  () =>
    section({ class: example.card, 'data-testid': 'direct-auth-dashboard' }, [
      heading({ class: example.title }, 'Dashboard'),
      p({ class: example.text }, DirectAuthDashboardView.greeting),
      a('direct-go-settings', { href: '/effect-ui-direct/auth/settings' }, 'Settings').pipe(
        CraftRouterLink(function* () {
          return { to: 'effect-ui-direct/auth/settings' };
        }),
      ),
    ]),
);

export default DirectAuthDashboard;
