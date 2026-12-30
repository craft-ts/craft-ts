import { pathParams, queryParamCodec, queryParams } from '@craft-ts/core';

/** Identifiant de la commande lu dans l'URL (`merci/:orderId`). */
export const orderIdPathParam = pathParams('orderId', {});

/** Montant facturé, lu dans l'URL (`?total=4.8`) : un rechargement le retrouve. */
export const paidTotalQueryParams = queryParams('payment', {
  state: {
    total: { codec: queryParamCodec.float(), fallbackValue: 0 },
  },
});
