/**
 * The play button follows the replay: pause while it plays, resume once
 * paused, « Rejouer » at the end. At the end it starts over, so the restart
 * button steps aside: one action, with its own accessible name.
 */
export function playButtonLabelKey(state: string) {
  switch (state) {
    case 'playing':
      return 'copy.copy129';
    case 'paused':
      return 'copy.copy130';
    case 'completed':
      return 'copy.copy131';
    default:
      return 'copy.copy132';
  }
}

export function playButtonAriaLabelKey(state: string) {
  switch (state) {
    case 'playing':
      return 'copy.copy137';
    case 'paused':
      return 'copy.copy138';
    case 'completed':
      return 'copy.copy139';
    default:
      return 'copy.copy140';
  }
}

/** At the end, « Rejouer » already starts over. */
export function restartHidden(state: string): boolean {
  return state === 'completed';
}
