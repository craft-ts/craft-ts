import { craftComputed, craftService } from '@craft-ts/core';
import {
  categoryName,
  categoryTone,
  euros,
  groupRule,
  productEmoji,
  stockLabel,
} from './shop-format';
import { productIdPathParam } from './product-id-path-params';
import { ShopUi } from './shop-state';
import { isAvailable } from '../shared/model';
import {
  openProductDataOf,
  productCardOf,
  StorefrontView,
} from './storefront-view';

/** La fiche ouverte, suivie depuis l'URL : passer d'un produit à l'autre réutilise la même page. */
export const { ProductView, provideProductView } = craftService(
  { name: 'productView', providedIn: 'toProvide' },
  function* () {
    const { storeQuery } = yield* StorefrontView();
    const productId = yield* productIdPathParam();
    const shopUi = yield* ShopUi();
    const currentProduct = yield* craftComputed('currentProduct', function* () {
      const id = yield* productId();
      return (yield* storeQuery.products()).find(
        (product) => product.id === id,
      );
    });
    yield* craftComputed('openProductData', function* () {
      const current = yield* currentProduct();
      return current && openProductDataOf(current);
    });
    yield* craftComputed('relatedCards', function* () {
      const current = yield* currentProduct();
      if (!current) return [];
      const others = (yield* storeQuery.products()).filter(
        (product) => product.id !== current.id && isAvailable(product),
      );
      return [
        ...others.filter(
          (product) => product.categoryId === current.categoryId,
        ),
        ...others.filter(
          (product) => product.categoryId !== current.categoryId,
        ),
      ]
        .slice(0, 3)
        .map(productCardOf);
    });
    yield* craftComputed('categoryLabel', function* () {
      const current = yield* currentProduct();
      return current
        ? categoryName(yield* storeQuery.categories(), current.categoryId)
        : '';
    });
    yield* craftComputed('stockLevel', function* () {
      const current = yield* currentProduct();
      if (current?.kind !== 'simple') return undefined;
      return current.stock <= 0 ? 'out' : current.stock <= 3 ? 'low' : 'ok';
    });
    yield* craftComputed('stockLabel', function* () {
      const current = yield* currentProduct();
      return current?.kind === 'simple'
        ? stockLabel(current.stock)
        : 'Formule à composer';
    });
    yield* craftComputed('formulaGroupsLabel', function* () {
      const current = yield* currentProduct();
      if (current?.kind !== 'formule') return '';
      const categories = yield* storeQuery.categories();
      return current.groups
        .map(
          (group) =>
            `${categoryName(categories, group.categoryId)} · ${groupRule(group)}`,
        )
        .join('  ·  ');
    });
    yield* craftComputed('formulaDisplayGroups', function* () {
      const current = yield* currentProduct();
      if (current?.kind !== 'formule') return [];
      const products = yield* storeQuery.simpleProducts();
      const categories = yield* storeQuery.categories();
      const picksByGroup = (yield* shopUi.formulaPicks())[current.id] ?? {};
      return current.groups.map((group) => {
        const picks = picksByGroup[group.id] ?? [];
        const options = products
          .filter((item) => item.categoryId === group.categoryId)
          .map((item) => ({
            item,
            selected: picks.includes(item.id),
            disabled:
              item.stock <= 0 ||
              (group.max > 1 &&
                picks.length >= group.max &&
                !picks.includes(item.id)),
            tone: categoryTone(item.categoryId),
            emoji: productEmoji(item),
            stockText:
              item.stock > 0
                ? `Inclus · ${stockLabel(item.stock).toLowerCase()}`
                : 'Épuisé',
          }));
        const names = picks.map(
          (id) => products.find((item) => item.id === id)?.name ?? id,
        );
        return {
          group,
          categoryLabel: categoryName(categories, group.categoryId),
          ruleLabel: groupRule(group),
          statusLabel: `${picks.length} / ${group.max}`,
          isComplete: picks.length >= group.min && picks.length <= group.max,
          selectionLabel: names.length
            ? names.join(', ')
            : group.min === 0
              ? 'Sans'
              : 'À choisir',
          options,
        };
      });
    });
    yield* craftComputed('formulaIsComplete', function* () {
      const current = yield* currentProduct();
      if (current?.kind !== 'formule') return false;
      const picks = (yield* shopUi.formulaPicks())[current.id] ?? {};
      return current.groups.every((group) => {
        const count = picks[group.id]?.length ?? 0;
        return count >= group.min && count <= group.max;
      });
    });
    yield* craftComputed('formulaPriceLabel', function* () {
      const current = yield* currentProduct();
      return current?.kind === 'formule' ? euros(current.price) : '';
    });
    yield* craftComputed('formulaButtonLabel', function* () {
      const current = yield* currentProduct();
      if (current?.kind !== 'formule') return 'Complétez vos choix';
      const picks = (yield* shopUi.formulaPicks())[current.id] ?? {};
      const complete = current.groups.every((group) => {
        const count = picks[group.id]?.length ?? 0;
        return count >= group.min && count <= group.max;
      });
      return complete
        ? `Ajouter au panier · ${euros(current.price)}`
        : 'Complétez vos choix';
    });
  },
);
