import { pathParams } from '@craft-ts/core';

/** Identifiant du produit lu dans l'URL (`produit/:productId`, `formule/:productId`), réactif d'une fiche à l'autre. */
export const productIdPathParam = pathParams('productId', {});
