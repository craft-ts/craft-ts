import { i18n } from '../../../shared/util/catalog';

/**
 * The play button follows the replay: pause while it plays, resume once
 * paused, « Rejouer » at the end. At the end it starts over, so the restart
 * button steps aside: one action, with its own accessible name.
 */
export function playButtonLabel(state: string): string {
  switch (state) {
    case 'playing':
      return i18n.t('copy.copy129');
    case 'paused':
      return i18n.t('copy.copy130');
    case 'completed':
      return i18n.t('copy.copy131');
    default:
      return i18n.t('copy.copy132');
  }
}

export function playButtonAriaLabel(state: string): string {
  switch (state) {
    case 'playing':
      return i18n.t('copy.copy137');
    case 'paused':
      return i18n.t('copy.copy138');
    case 'completed':
      return i18n.t('copy.copy139');
    default:
      return i18n.t('copy.copy140');
  }
}

/** At the end, « Rejouer » already starts over. */
export function restartHidden(state: string): boolean {
  return state === 'completed';
}
