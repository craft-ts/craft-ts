// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region component
import { craftComponent, div, h2 } from '@craft-ts/component';
import { craftService, state } from '@craft-ts/core';
import { assign, unit } from '@craft-ts/style';
import { card, cardVars } from './card.style';

const { UploadCardView, provideUploadCardView } = craftService(
  { name: 'uploadCardView', providedIn: 'toProvide' },
  function* () {
    yield* state('progress', 40);
    // The variant's point, or null for none: the attribute is then removed.
    yield* state('tone', 'danger' as 'danger' | null);
  },
);

const UploadCard = craftComponent(
  'UploadCard',
  { providers: [provideUploadCardView()] },
  function* () {
    // One constant class per element; the variant is an attribute.
    return div(
      {
        class: card.root,
        'data-cardTone': function* () {
          return yield* (yield* UploadCardView()).tone();
        },
      },
      [
        h2({ class: card.title }, 'Upload'),
        div({
          class: card.bar,
          // The only thing `style:` accepts: a typed variable, written by assign.
          style: function* () {
            return assign(
              cardVars.progress,
              unit.pct(yield* (yield* UploadCardView()).progress()),
            );
          },
        }),
      ],
    );
  },
);
// #endregion component

describe('guide/components/styles.md', () => {
  it('binds sheet classes, a data-* variant and a typed variable', () => {
    const host = document.createElement('div');
    document.body.append(host);
    mountCraftComponent(UploadCard, host, CraftTestBed.inject(CraftInjector));
    CraftTestBed.tick();

    const root = host.firstElementChild as HTMLElement;
    expect(root.className).toBe(card.root);
    expect(root.getAttribute('data-cardTone')).toBe('danger');
    const bar = root.querySelector('div') as HTMLElement;
    expect(bar.style.getPropertyValue('--card-progress')).toBe('40%');
  });
});
