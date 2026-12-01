/**
 * Effect UI "Auth", the settings: where the session ends. Signing out only
 * clears the session; the page's live guard is what leaves it.
 */
import {
  button,
  craftComponent, withProviders,
  heading,
  p,
  section,
} from '@craft-ts/component';
import { craftComputed, craftService } from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { EffectAuthSession } from './auth-session';

export const { EffectAuthSettingsView, provideEffectAuthSettingsView } =
  craftService(
    { name: 'effectAuthSettingsView', providedIn: 'toProvide' },
    function* () {
      const { session } = yield* EffectAuthSession();
      yield* craftComputed('account', function* () {
        const current = yield* session();
        return current ? `${current.name} <${current.email}>` : '';
      });
    },
  );

const EffectAuthSettings = craftComponent(
  'EffectAuthSettings',
  () =>
    section({ class: example.card, 'data-testid': 'effect-auth-settings' }, [
      heading({ class: example.title }, 'Settings'),
      p({ class: example.text }, EffectAuthSettingsView.account),
      button('sign-out',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          click: EffectAuthSession.session.signOut,
        },
        'Sign out',
      ),
    ]),
).pipe(withProviders([provideEffectAuthSettingsView()]));

export default EffectAuthSettings;
