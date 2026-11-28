/** Effect UI "Auth", the settings: where the session ends. */
import {
  button,
  craftComponent,
  heading,
  p,
  section,
} from '@craft-ts/component';
import {
  CraftRouter,
  craftComputed,
  craftMethod,
  craftService,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { EffectAuthSession } from './auth-session';

export const { EffectAuthSettingsView, provideEffectAuthSettingsView } =
  craftService(
    { name: 'effectAuthSettingsView', providedIn: 'toProvide' },
    function* () {
      const { session } = yield* EffectAuthSession();
      const router = yield* CraftRouter(undefined, ({ navigate }) => ({
        navigate,
      }));

      yield* craftComputed('account', function* () {
        const current = yield* session();
        return current ? `${current.name} <${current.email}>` : '';
      });
      yield* craftMethod('signOut', function* () {
        yield* session.signOut();
        void router.navigate({ to: 'effect-ui/auth' });
      });
    },
  );

const EffectAuthSettings = craftComponent(
  'EffectAuthSettings',
  { providers: [provideEffectAuthSettingsView()] },
  () =>
    section({ class: example.card, 'data-testid': 'effect-auth-settings' }, [
      heading({ class: example.title }, 'Settings'),
      p({ class: example.text }, EffectAuthSettingsView.account),
      button(
        'sign-out',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          click: EffectAuthSettingsView.signOut,
        },
        'Sign out',
      ),
    ]),
);

export default EffectAuthSettings;
