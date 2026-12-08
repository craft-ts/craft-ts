// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region card
import { craftComponent, div, h2 } from '@craft-ts/component';
import { cardSheet } from './card.style';

const Card = craftComponent('Card', {}, () =>
  div({ class: cardSheet.root, role: 'article' }, [h2('A card')]),
);

// The caller's class merges with the root element's class.
const FeaturedCard = craftComponent('FeaturedCard', {}, () =>
  Card({ class: cardSheet.featured, 'data-testid': 'featured-card' }),
);
// #endregion card

describe('guide/components/customization.md #card', () => {
  it('merges the caller class with the host default', () => {
    const host = document.createElement('div');
    document.body.append(host);
    mountCraftComponent(FeaturedCard, host, CraftTestBed.inject(CraftInjector));
    CraftTestBed.tick();

    const card = host.querySelector('[data-testid="featured-card"]');
    expect(card?.getAttribute('role')).toBe('article');
    for (const atom of `${cardSheet.root} ${cardSheet.featured}`.split(' ')) {
      expect(card?.classList.contains(atom)).toBe(true);
    }
  });
});
