/**
 * Effect UI "Auth", the settings: where the session ends. Signing out only
 * clears the session; the page's live guard is what leaves it.
 */
import {
  button,
  craftComponent,
  heading,
  p,
  section,
} from '@craft-ts/component';
import { craftComputed, craftService } from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { DirectAuthSession } from './auth-session';

export const { DirectAuthSettingsView, provideDirectAuthSettingsView } =
  craftService(
    { name: 'directAuthSettingsView', providedIn: 'toProvide' },
    function* () {
      const { session } = yield* DirectAuthSession();
      yield* craftComputed('account', function* () {
        const current = yield* session.value();
        return current ? `${current.name} <${current.email}>` : '';
      });
    },
  );

const DirectAuthSettings = craftComponent(
  'DirectAuthSettings',
  { providers: [provideDirectAuthSettingsView()] },
  () =>
    section({ class: example.card, 'data-testid': 'direct-auth-settings' }, [
      heading({ class: example.title }, 'Settings'),
      p({ class: example.text }, DirectAuthSettingsView.account),
      button('direct-sign-out',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          click: DirectAuthSession.session.signOut,
        },
        'Sign out',
      ),
    ]),
);

export default DirectAuthSettings;
