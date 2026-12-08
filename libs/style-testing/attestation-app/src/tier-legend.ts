import {
  craftComponent,
  li,
  span,
  ul,
  withComponentProviders,
  type Input,
} from '@craft-ts/component';
import { craftComputed, craftService } from '@craft-ts/core';
import { TIERS } from '@craft-ts/style-testing/review/frame';
import type { Messages } from './messages';
import { tierLegend } from './tier-legend.style';

/**
 * One line of the legend, drawn from the same object that paints the frame.
 *
 * The swatch takes its colour and its border style from `TIERS`, so a legend
 * that says "dotted orange" cannot survive the outline becoming something
 * else. Kept local (not exported): it returns a Craft node directly, and
 * craft-ts/require-craft-component-for-exported-node-factory only allows
 * that for a factory private to its file.
 */
const legendEntry = (
  name: keyof typeof TIERS,
  options: {
    readonly hidden?: () => Generator<unknown, boolean>;
    /** Overrides the tier's wording when the card knows something better. */
    readonly label?: () => Generator<unknown, string>;
  } = {},
) =>
  li(
    {
      class: tierLegend.entry,
      ...(options.hidden ? { hidden: options.hidden } : {}),
    },
    [
      span({
        class: tierLegend.swatch,
        'data-tier': name,
        'aria-hidden': 'true',
      }),
      options.label ?? TIERS[name].label,
    ],
  );

/**
 * What the outlines drawn into the replay frame mean. Without it a reviewer
 * meets a dotted orange box around a button they never touched and has no
 * way to find out what it is telling them.
 */
export const { TierLegendView, provideTierLegendView } = craftService(
  { name: 'tierLegendView', providedIn: 'toProvide' },
  function* (serviceInputs: {
    readonly $provided: {
      readonly showing: Input<boolean>;
      readonly changedCount: Input<number>;
      readonly coveredCount: Input<number>;
      readonly chromeNames: Input<readonly string[]>;
      readonly t: Input<Messages>;
    };
  }) {
    const inputs = serviceInputs.$provided;
    const { showing, changedCount, coveredCount, chromeNames, t } = inputs;
    yield* craftComputed('hiddenLegend', function* () {
      return !(yield* showing());
    });
    yield* craftComputed('subjectLabel', function* () {
      return (yield* t()).tierSubject;
    });
    yield* craftComputed('changedHidden', function* () {
      return (yield* changedCount()) === 0;
    });
    yield* craftComputed('changedLabel', function* () {
      return (yield* t()).tierChanged;
    });
    yield* craftComputed('occludedHidden', function* () {
      return (yield* coveredCount()) === 0;
    });
    // Named when the replay knows the name. "Covered by the page's own
    // overlay" asked the reviewer to work out what an overlay is and which
    // one; this points at the same thing the lift control above removes.
    yield* craftComputed('occludedLabel', function* () {
      const covering = yield* chromeNames();
      const say = yield* t();
      if (covering.length === 1) {
        return say.tierOccludedOne(covering[0] ?? '');
      }
      return covering.length > 1
        ? say.tierOccludedMany(covering.length)
        : say.tierOccludedUnknown;
    });
    yield* craftComputed('pickedLabel', function* () {
      return (yield* t()).tierPicked;
    });
  },
);

export const TierLegend = craftComponent(
  'TierLegend',
  {},
  (_inputs: {
    readonly showing: Input<boolean>;
    readonly changedCount: Input<number>;
    readonly coveredCount: Input<number>;
    readonly chromeNames: Input<readonly string[]>;
    readonly t: Input<Messages>;
  }) =>
    ul(
      {
        class: tierLegend.root,
        hidden: function* () {
          return yield* (yield* TierLegendView()).hiddenLegend();
        },
      },
      [
        legendEntry('subject', {
          label: function* () {
            return yield* (yield* TierLegendView()).subjectLabel();
          },
        }),
        legendEntry('changed', {
          hidden: function* () {
            return yield* (yield* TierLegendView()).changedHidden();
          },
          label: function* () {
            return yield* (yield* TierLegendView()).changedLabel();
          },
        }),
        legendEntry('occluded', {
          hidden: function* () {
            return yield* (yield* TierLegendView()).occludedHidden();
          },
          label: function* () {
            return yield* (yield* TierLegendView()).occludedLabel();
          },
        }),
        legendEntry('picked', {
          label: function* () {
            return yield* (yield* TierLegendView()).pickedLabel();
          },
        }),
      ],
    ),
).pipe(withComponentProviders((inputs) => [provideTierLegendView(inputs)]));
