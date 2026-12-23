import {
  a,
  aside,
  button,
  craftComponent,
  div,
  heading,
  headingSection,
  ifNode,
  li,
  main,
  p,
  section,
  span,
  strong,
  ul,
} from '@craft-ts/component';
import { withProviders, CraftRouter, CraftRouterLink } from '@craft-ts/core';
import { categoryTone, productEmoji } from './shop-format';
import { Cart, ShopUi } from './shop-state';
import { StorefrontView, provideStorefrontView } from './storefront-view';
import { ProductView, provideProductView } from './product-view';

const FormulaComposer = craftComponent(
  'EcommerceFormulaComposer',
  function* () {
    const cart = yield* Cart();
    const shopUi = yield* ShopUi();
    const {
      currentProduct,
      formulaDisplayGroups,
      formulaIsComplete,
      formulaPriceLabel,
      formulaButtonLabel,
    } = yield* ProductView();
    const formula = yield* currentProduct();
    if (!formula || formula.kind !== 'formule')
      return div({ class: 'empty-state' }, [
        heading({ level: 2 }, 'Cette formule est introuvable.'),
        a('missing-formula-shop', { class: 'button' }, 'Voir la boutique').pipe(
          CraftRouterLink({ to: 'catalogue' }),
        ),
      ]);
    const displayGroups = yield* formulaDisplayGroups();
    return div({ class: 'composer' }, [
      div(
        { class: 'composer-steps' },
        displayGroups.map((displayGroup, index) => {
          const { group } = displayGroup;
          return section({ class: 'step' }, [
            div({ class: 'step-head' }, [
              span({ class: 'step-number' }, String(index + 1)),
              div([
                heading(
                  { level: 2, class: 'step-title' },
                  `Choisissez : ${displayGroup.categoryLabel.toLowerCase()}`,
                ),
                span({ class: 'muted' }, displayGroup.ruleLabel),
              ]),
              span(
                {
                  class: 'step-status',
                  'data-done': displayGroup.isComplete ? 'true' : undefined,
                },
                displayGroup.statusLabel,
              ),
            ]),
            div({ class: 'options' }, [
              ...displayGroup.options.map((option) =>
                button(
                  'formula-choice',
                  {
                    type: 'button',
                    class: 'option',
                    'aria-pressed': option.selected ? 'true' : 'false',
                    disabled: option.disabled,
                    *click() {
                      yield* shopUi.formulaPicks.toggle(
                        formula.id,
                        group,
                        option.item.id,
                      );
                    },
                  },
                  [
                    span(
                      {
                        class: 'option-emoji',
                        'data-tone': option.tone,
                        'aria-hidden': 'true',
                      },
                      option.emoji,
                    ),
                    span({ class: 'option-text' }, [
                      strong(option.item.name),
                      span({ class: 'muted' }, option.stockText),
                    ]),
                    span({ class: 'option-check', 'aria-hidden': 'true' }, '✓'),
                  ],
                ),
              ),
              ...(displayGroup.options.length
                ? []
                : [
                    p(
                      { class: 'muted' },
                      'Aucun produit disponible dans cette catégorie.',
                    ),
                  ]),
            ]),
          ]);
        }),
      ),
      aside({ class: 'summary' }, [
        div({ class: 'summary-head' }, [
          span(
            {
              class: 'summary-emoji',
              'data-tone': categoryTone(formula.categoryId),
              'aria-hidden': 'true',
            },
            productEmoji(formula),
          ),
          div([
            strong(formula.name),
            p({ class: 'muted' }, formula.description),
          ]),
        ]),
        ul(
          { class: 'summary-list' },
          displayGroups.map((displayGroup) =>
            li([
              span({ class: 'muted' }, displayGroup.categoryLabel),
              span(displayGroup.selectionLabel),
            ]),
          ),
        ),
        div({ class: 'summary-total' }, [
          span('Prix de la formule'),
          strong(formulaPriceLabel),
        ]),
        button(
          'add-formula',
          {
            type: 'button',
            class: 'button button-block',
            disabled: function* () {
              return !(yield* formulaIsComplete());
            },
            *click() {
              const picks = (yield* shopUi.formulaPicks())[formula.id] ?? {};
              yield* cart.cartLines.addFormula({
                productId: formula.id,
                quantity: 1,
                selections: formula.groups.map((group) => ({
                  groupId: group.id,
                  productIds: [...(picks[group.id] ?? [])],
                })),
              });
              yield* shopUi.formulaPicks.forget(formula.id);
              yield* CraftRouter.navigate({ to: 'panier' });
            },
          },
          formulaButtonLabel,
        ),
        p(
          { class: 'muted small' },
          'Les éléments choisis sont inclus dans le prix de la formule.',
        ),
      ]),
    ]);
  },
);

export const FormulaPage = craftComponent('EcommerceFormulaPage', function* () {
  const { storeQuery } = yield* StorefrontView();
  return main({ 'aria-busy': storeQuery.isLoading }, [
    a('formula-back', { class: 'text-link back-link' }, '← La boutique').pipe(
      CraftRouterLink({ to: 'catalogue' }),
    ),
    span({ class: 'eyebrow' }, 'À composer'),
    heading({ class: 'page-title' }, 'Composez votre formule'),
    p(
      { class: 'subtitle' },
      'Choisissez chaque élément, le récapitulatif se met à jour au fil de vos choix.',
    ),
    ifNode(
      storeQuery.isLoading,
      () => div({ class: 'panel skeleton tall' }),
      () => headingSection(FormulaComposer()),
    ),
  ]);
}).pipe(withProviders(() => [provideStorefrontView(), provideProductView()]));
