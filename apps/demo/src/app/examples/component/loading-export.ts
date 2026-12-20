import {
  asyncStateNode,
  button,
  craftComponent,
  details,
  div,
  h,
  heading,
  ifNode,
  section,
  span,
  summary,
  textarea,
} from '@craft-ts/component';
import {
  asyncProcess,
  craftComputed,
  craftMethod,
  craftService,
  craftSleep,
  sourceGroup$,
  withProviders,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { exportUi as ui } from './loading-export.style';

const total = 128;
const batchSize = 16;

const { OrderExportView, provideOrderExportView } = craftService(
  { name: 'orderExportView', providedIn: 'toProvide' },
  function* () {
    const written$ = yield* sourceGroup$<number>()('written$', [
      'started',
      'batchReady',
    ]);
    yield* craftComputed('idleHint', () => {
      return written$.value() === undefined
        ? '128 commandes de la veille · 8 lots'
        : 'Export annulé. Relancez-le pour repartir de zéro.';
    });
    // Cancelling a later run restores the previous resolved resource.
    yield* craftComputed('resultHint', () =>
      written$.value() === total
        ? '128 commandes exportées · Afficher le CSV'
        : 'Export annulé · Afficher le CSV précédent',
    );
    yield* asyncProcess(
      'orderExport',
      {
        method: (_event: MouseEvent) => ({}),
        loader: function* ({ abortSignal }) {
          const rows: string[] = [];
          written$.started(0);
          while (rows.length < total) {
            yield* craftSleep(400, {
              signal: abortSignal,
              owner: 'order-export-batch',
            });
            const end = Math.min(rows.length + batchSize, total);
            for (let i = rows.length; i < end; i++) {
              const channel = i < 76 ? 'En ligne' : 'Boutique';
              rows.push([4526 + i, channel, i < 76 ? 55 : 45].join(';'));
            }
            written$.batchReady(rows.length);
          }
          return { csv: ['Commande;Canal;Montant EUR', ...rows].join('\n') };
        },
      },
      function* ({ cancelLoading, resource, settledState }) {
        yield* craftMethod('cancel', () => cancelLoading());
        yield* craftComputed('ready', function* () {
          return (yield* resource.status()) === 'resolved';
        });
        yield* craftComputed('csv', function* () {
          return (yield* settledState()).csv;
        });
      },
    );
  },
);

const progress = () =>
  div({ class: ui.row }, [
    h('progress', {
      class: ui.meter,
      max: total,
      value: OrderExportView.written$.value,
      'aria-label': 'Commandes exportées',
    }),
    span([
      span({ class: ui.count }, OrderExportView.written$.value),
      ' / 128 commandes',
    ]),
  ]);

export const loadingExport = craftComponent('loadingExport', () =>
  section({ class: ui.card }, [
    div({ class: ui.header }, [
      heading({ class: ui.title }, 'Export des commandes'),
      ifNode(
        'orderExportRunning',
        OrderExportView.orderExport.isLoading,
        () =>
          button(
            'cancelOrderExport',
            {
              class: [buttonUi.root, ui.trigger],
              'data-variant': 'secondary',
              type: 'button',
              click: OrderExportView.orderExport.cancel,
            },
            'Annuler',
          ),
        () =>
          button(
            'startOrderExport',
            {
              class: [buttonUi.root, ui.trigger],
              'data-variant': 'secondary',
              type: 'button',
              click: OrderExportView.orderExport.method,
            },
            'Préparer le CSV',
          ),
      ),
    ]),
    div({ class: ui.progressLine }, [
      asyncStateNode(OrderExportView.orderExport, {
        idle: () => span({ class: ui.detail }, OrderExportView.idleHint),
        loading: progress,
        reloading: progress,
      }),
    ]),
    div({ class: ui.result }, [
      ifNode('orderExportReady', OrderExportView.orderExport.ready, () =>
        details([
          summary(
            'showOrderCsv',
            { class: ui.summary },
            OrderExportView.resultHint,
          ),
          textarea('orderCsv', {
            class: ui.csv,
            readOnly: true,
            rows: 6,
            'aria-label': 'CSV à copier',
            value: OrderExportView.orderExport.csv,
          }),
        ]),
      ),
    ]),
  ]),
).pipe(withProviders(() => [provideOrderExportView()]));
