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
        // Le serveur ne renomme que dans les projets chargés, comme pour un
        // `.ts` : une spec est ouverte.
        open: [`${folder}/tsrx/loading-orders-tsrx.ssr.spec.ts`],
        files: ['.tsrx', '.ssr.spec.ts', '.types.spec.ts'],
        count: 7,
      },
    ],
  },
  tasks: {
    page: `${folder}/tsrx/task-board-tsrx.tsrx`,
    errors: [
      {
        label: 'propriété inconnue',
        from: ').title}',
        to: ').titel}',
        expect: /titel/,
      },
      {
        label: 'entrée manquante sur la ligne',
        from: '<taskRowTsrx task={task} />',
        to: '<taskRowTsrx />',
        expect: /task|argument/i,
      },
      {
        label: 'balise mal fermée',
        from: '</heading>',
        to: '</headin>',
        expect: /closing tag/,
      },
    ],
    hovers: [
      {
        needle: 'TaskRowView()).title',
        offset: 16,
        expect: /title.*string/,
      },
      { needle: 'for (const task', offset: 12, expect: /task.*Task/ },
      { needle: '<taskRowTsrx', offset: 3, expect: /taskRowTsrx/ },
      {
        needle: 'onInput={function* (event)',
        offset: 21,
        expect: /event.*TextInputElement/,
      },
    ],
    completions: [
      {
        label: 'après machine. en cours de frappe',
        from: 'click={TaskRowView.machine.start}',
        to: 'click={TaskRowView.machine.}',
        after: 'click={TaskRowView.machine.',
        expect: ['start', 'finish', 'reopen'],
      },
      {
        label: 'après event.currentTarget.',
        after: 'event.currentTarget.',
        expect: ['value'],
        max: 1000,
      },
    ],
    definitions: [
      {
        needle: 'TaskRowView()).title',
        offset: 2,
        expect: { file: 'task-board.ts', word: 'TaskRowView' },
      },
      {
        needle: '<taskRowTsrx',
        offset: 3,
        expect: { file: 'task-board-tsrx.tsrx', word: 'taskRowTsrx' },
      },
      {
        needle: 'class={taskBoard.row}',
        offset: 9,
        expect: { file: 'task-board.style.ts', word: 'taskBoard' },
      },
    ],
    renames: [
      {
        needle: 'for (const task',
        offset: 12,
        word: 'task',
        to: 'entry',
        files: ['.tsrx'],
        // La déclaration, `key task.id` et la valeur de la propriété `task`.
        count: 3,
      },
      {
        needle: 'export const taskBoardTsrx',
        offset: 14,
        word: 'taskBoardTsrx',
        to: 'tasksPage',
        open: [`${folder}/tsrx/task-board-tsrx.ssr.spec.ts`],
        files: ['.tsrx', '.ssr.spec.ts', '.types.spec.ts'],
        count: 7,
      },
    ],
  },
};
