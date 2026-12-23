import { isPromoted, promotedPrice, type Promotion } from '../shared/promotion';
import type { CartLine, Product } from '../shared/model';
import { hasAgentDemoBug } from './agent-demo-switches';

// Lecture paresseuse d'une valeur du gabarit (élément de forNode, computed, générateur).
export type Read<T> = () => Generator<unknown, T, unknown>;

/** Le prix d'un produit à l'heure de la vitrine : remisé tant que la promotion court. */
export interface Pricing {
  readonly price: (product: Product) => Generator<unknown, number, unknown>;
  readonly promoted: (product: Product) => Generator<unknown, boolean, unknown>;
  readonly total: (
    lines: readonly CartLine[],
  ) => Generator<unknown, number, unknown>;
}
export function pricingOf(
  promotion: Read<Promotion | undefined>,
  products: Read<readonly Product[]>,
  now: Read<number>,
): Pricing {
  return {
    price: function* (product) {
      return promotedPrice(product, yield* promotion(), yield* now());
    },
    promoted: function* (product) {
      return isPromoted(product, yield* promotion(), yield* now());
    },
    total: function* (lines) {
      const promo = yield* promotion();
      const at = yield* now();
      const catalogue = yield* products();
      return lines.reduce((sum, line) => {
        const product = catalogue.find((item) => item.id === line.productId);
        if (!product) return sum;
        const lineTotal = promotedPrice(product, promo, at) * line.quantity;
        // The agent demo's bug, off unless the dev server turns it on: the line
        // total of a promoted product taken several times is discounted again,
        // although its unit price already was. See guide/ai/agent-demo.
        if (hasAgentDemoBug('double-discount') && line.quantity > 1)
          return (
            sum + promotedPrice({ ...product, price: lineTotal }, promo, at)
          );
        return sum + lineTotal;
      }, 0);
    },
  };
}
