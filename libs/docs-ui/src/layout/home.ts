import {
  a,
  craftComponent,
  div,
  figcaption,
  figure,
  heading,
  p,
  renderContent,
  section,
  span,
  type ContentSlot,
  type CraftNodeChild,
  type Input,
} from '@craft-ts/component';
import { DocLinkButton, type ButtonVariant } from '@craft-ts/ui';
import { DocContours, DocForest } from '@craft-ts/ui';
import { DocLogo } from '@craft-ts/ui';
import { withBase } from '../site/site.ts';
import { homeUi } from './home.style.ts';

export interface HomeAction {
  /** `brand` is the filled one; anything else is the quiet one. */
  readonly theme: 'brand' | 'alt';
  readonly text: string;
  readonly link: string;
}

export interface HomeFeature {
  readonly title: string;
  readonly details: string;
  /** Without a link the card is a statement, not a door. */
  readonly link: string;
}

export interface HomeHero {
  /** The small label above the title: the name of the project. */
  readonly name: string;
  readonly text: string;
  readonly tagline: string;
  readonly actions: readonly HomeAction[];
  /** One quiet line under the calls to action: what a reader should know first. */
  readonly note?: string;
  /** The caption under the mark, the way a figure of a book has one. Left out, the mark has none. */
  readonly plateCaption?: string;
}

export interface HomeInput {
  readonly hero: Input<HomeHero>;
  readonly features: Input<readonly HomeFeature[]>;
  readonly base: Input<string>;
  /** The plate itself. Left out, it is the craft-ts mark. */
  readonly drawing?: ContentSlot;
  /** What stands under the plate: a card that is the site's, not the theme's. */
  readonly extra: ContentSlot;
  /** What the page writes under the cards. */
  readonly rest?: ContentSlot;
}

/**
 * The front page: a plate with the promise on the left and a drawing (or an
 * example) on the
 * right (the craft-ts mark when the site gives none), the forest along its foot,
 * then the features in cards. Only the first call to action is filled; the rest
 * are quiet, so one thing is asked.
 */
export const DocHome = craftComponent('DocHome', function* (props: HomeInput) {
  const hero = yield* props.hero();
  const features = yield* props.features();
  const base = yield* props.base();

  const actions = hero.actions.map(
    (action): CraftNodeChild =>
      DocLinkButton({
        label: function* () {
          return action.text;
        },
        href: function* () {
          return withBase(base, action.link);
        },
        variant: function* () {
          return (
            action.theme === 'brand' ? 'primary' : 'secondary'
          ) as ButtonVariant;
        },
      }),
  );

  const cards = features.map((feature, index): CraftNodeChild => {
    const body: CraftNodeChild[] = [
      span({ class: homeUi.cardContour, 'aria-hidden': 'true' }),
      div({ class: homeUi.cardHead }, [
        span(
          { class: homeUi.cardIndex, 'aria-hidden': 'true' },
          String(index + 1).padStart(2, '0'),
        ),
        span({ class: homeUi.cardBadge, 'aria-hidden': 'true' }, [
          span({ class: homeUi.cardGlyph }),
        ]),
      ]),
      span({ class: homeUi.cardTitle }, feature.title),
      p({ class: homeUi.cardText }, feature.details),
      // Only a door says where it leads; a statement has nothing to point at.
      ...(feature.link
        ? [span({ class: homeUi.cardGo, 'aria-hidden': 'true' }, '\u2192')]
        : []),
    ];
    return feature.link
      ? a(
          'docHomeFeature',
          { class: homeUi.card, href: withBase(base, feature.link) },
          body,
        )
      : div({ class: homeUi.card }, body);
  });

  return div([
    section({ class: homeUi.hero }, [
      DocContours({}),
      div({ class: homeUi.heroGrid }, [
        div([
          p({ class: homeUi.eyebrow }, hero.name),
          heading({ class: homeUi.title }, hero.text),
          p({ class: homeUi.tagline }, hero.tagline),
          div({ class: homeUi.actions }, actions),
          ...(hero.note ? [p({ class: homeUi.note }, hero.note)] : []),
        ]),
        figure({ class: homeUi.figure }, [
          props.drawing
            ? div(
                { class: homeUi.drawing },
                renderContent('drawing', props.drawing),
              )
            : div({ class: homeUi.mark }, [DocLogo({})]),
          ...(hero.plateCaption
            ? [figcaption({ class: homeUi.caption }, hero.plateCaption)]
            : []),
          div({ class: homeUi.extra }, renderContent('extra', props.extra)),
        ]),
      ]),
      div({ class: homeUi.forest }, [DocForest({})]),
    ]),
    div({ class: homeUi.features }, cards),
    ...(props.rest
      ? [div({ class: homeUi.rest }, renderContent('rest', props.rest))]
      : []),
  ]);
});

export interface NotFoundInput {
  readonly eyebrow: Input<string>;
  readonly heading: Input<string>;
  readonly message: Input<string>;
  readonly homeLabel: Input<string>;
  readonly homeHref: Input<string>;
}

/**
 * The page for a path that leads nowhere. It says so plainly, gives one way
 * back, and keeps the forest: a dead end should still feel like the same site.
 */
export const DocNotFound = craftComponent(
  'DocNotFound',
  function* (props: NotFoundInput) {
    const eyebrow = yield* props.eyebrow();
    const headingText = yield* props.heading();
    const message = yield* props.message();
    return section({ class: homeUi.lost }, [
      DocContours({}),
      div({ class: homeUi.lostBody }, [
        p({ class: homeUi.eyebrow }, eyebrow),
        heading({ class: homeUi.lostTitle }, headingText),
        p({ class: homeUi.tagline }, message),
        div({ class: homeUi.actions }, [
          DocLinkButton({
            label: props.homeLabel,
            href: props.homeHref,
            variant: function* () {
              return 'primary' as const;
            },
          }),
        ]),
      ]),
      div({ class: homeUi.forest }, [DocForest({})]),
    ]);
  },
);
