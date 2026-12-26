/** Ce que `measure-editor.mjs` demande au serveur, page par page. */
const folder = 'apps/demo/src/app/examples';
const orders = `${folder}/tsrx/loading-orders-tsrx.tsrx`;

export const pages = {
  orders: {
    page: orders,
    errors: [
      {
        label: 'propriété inconnue',
        from: '(yield* order()).customer',
        to: '(yield* order()).custmer',
        expect: /custmer/,
      },
      {
        label: 'balise mal fermée',
        from: '</heading>',
        to: '</headin>',
        expect: /closing tag/,
      },
      {
        label: 'syntaxe refusée',
        from: '<heading class={ui.title}>',
        to: '<style>.a{}</style><heading class={ui.title}>',
        expect: /style/i,
      },
    ],
    hovers: [
      {
        needle: 'LoadingOrdersView.recentOrders',
        offset: 20,
        expect: /recentOrders/,
      },
      { needle: 'for (const order', offset: 12, expect: /order/ },
      { needle: '<dispatchReceipt', offset: 3, expect: /dispatchReceipt/ },
      { needle: 'const item = yield', offset: 7, expect: /item.*city/ },
      { needle: 'class={ui.title}', offset: 11, expect: /title/ },
    ],
    completions: [
      {
        label: 'après LoadingOrdersView. dans le code complet',
        after: 'disabled={LoadingOrdersView.',
        expect: ['recentOrders', 'dispatchOrder'],
      },
      {
        label: 'après LoadingOrdersView. en cours de frappe',
        from: 'disabled={LoadingOrdersView.recentOrders.isLoading}',
        to: 'disabled={LoadingOrdersView.}',
        after: 'disabled={LoadingOrdersView.',
        expect: ['recentOrders', 'dispatchOrder'],
      },
    ],
    definitions: [
      {
        needle: 'LoadingOrdersView.recentOrders',
        offset: 2,
        expect: {
          file: 'loading-orders.service.ts',
          word: 'LoadingOrdersView',
        },
      },
      {
        needle: '<dispatchReceipt',
        offset: 3,
        expect: {
          file: 'loading-orders-dispatch.ts',
          word: 'dispatchReceipt',
        },
      },
      {
        needle: '{skeletonRow()}',
        offset: 3,
        expect: { file: 'loading-orders-tsrx.tsrx', word: 'skeletonRow' },
      },
      {
        from: `${folder}/tsrx/loading-orders-tsrx.ssr.spec.ts`,
        needle: 'loadingOrdersTsrx',
        offset: 2,
        expect: {
          file: 'loading-orders-tsrx.tsrx',
          word: 'loadingOrdersTsrx',
        },
      },
    ],
    renames: [
      {
        needle: 'const skeletonRow',
        offset: 8,
        word: 'skeletonRow',
        to: 'emptyRow',
        files: ['.tsrx'],
        count: 6,
      },
      {
        needle: 'for (const order',
        offset: 12,
        word: 'order',
        to: 'entry',
        files: ['.tsrx'],
        // La déclaration, `key order.id` et les sept lectures du corps.
        count: 9,
      },
      {
        needle: 'export const loadingOrdersTsrx',
        offset: 14,
        word: 'loadingOrdersTsrx',
        to: 'ordersPage',
        files: ['.tsrx', '.ssr.spec.ts', '.types.spec.ts'],
        count: 7,
      },
    ],
  },
};
