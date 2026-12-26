import {
  isAvailable,
  type CatalogPage,
  type Category,
  type Product,
} from './model.ts';

export const CATALOG_PAGE_SIZE = 4;

export interface CatalogPageRequest {
  readonly query: string;
  /** `all`, ou une catégorie inconnue, ne filtre rien. */
  readonly category: string;
  readonly page: number;
}

/**
 * Filtre, range et découpe le catalogue. Les produits épuisés restent visibles,
 * en fin de liste, pour qu'on sache qu'ils reviendront : le classement précède
 * le découpage, sinon chaque page aurait les siens.
 */
export function catalogPageOf(
  catalog: {
    readonly categories: readonly Category[];
    readonly products: readonly Product[];
  },
  request: CatalogPageRequest,
): CatalogPage {
  const query = request.query.trim().toLocaleLowerCase('fr-FR');
  const category = catalog.categories.some(
    (known) => known.id === request.category,
  )
    ? request.category
    : undefined;
  const matches = catalog.products.filter(
    (product) =>
      (category === undefined || product.categoryId === category) &&
      `${product.name} ${product.description}`
        .toLocaleLowerCase('fr-FR')
        .includes(query),
  );
  const ranked = [
    ...matches.filter(isAvailable),
    ...matches.filter((product) => !isAvailable(product)),
  ];
  const pageCount = Math.max(1, Math.ceil(ranked.length / CATALOG_PAGE_SIZE));
  const page = Number.isSafeInteger(request.page)
    ? Math.min(Math.max(request.page, 1), pageCount)
    : 1;
  return {
    items: ranked.slice(
      (page - 1) * CATALOG_PAGE_SIZE,
      page * CATALOG_PAGE_SIZE,
    ),
    page,
    pageCount,
    total: ranked.length,
  };
}
