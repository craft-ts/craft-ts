import { describe, expect, it } from 'vitest';
import { i18n } from '../../shared/util/catalog';
import {
  playButtonAriaLabelKey,
  playButtonLabelKey,
  restartHidden,
} from './replay-transport';

const playButtonLabel = (state: string) => i18n.t(playButtonLabelKey(state));
const playButtonAriaLabel = (state: string) =>
  i18n.t(playButtonAriaLabelKey(state));

describe('replay transport', () => {
  it('offers one way to start over at the end: the play button, « Rejouer »', () => {
    expect(playButtonLabel('completed')).toBe('Rejouer');
    expect(playButtonAriaLabel('completed')).toBe(
      'Rejouer le replay depuis le début',
    );
    expect(restartHidden('completed')).toBe(true);
  });

  it('keeps restart beside play/pause while the replay runs', () => {
    for (const state of ['playing', 'paused', 'error', 'ready'] as const) {
      expect(restartHidden(state)).toBe(false);
      expect(playButtonAriaLabel(state)).not.toBe(
        'Recommencer le replay depuis le début',
      );
    }
    expect(playButtonLabel('playing')).toBe('Pause');
    expect(playButtonAriaLabel('playing')).toBe('Mettre le replay en pause');
    expect(playButtonAriaLabel('paused')).toBe('Reprendre le replay');
    expect(playButtonAriaLabel('ready')).toBe('Lecture à vitesse réelle');
  });
});
