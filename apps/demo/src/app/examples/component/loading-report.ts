import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  heading,
  p,
  section,
  span,
} from '@craft-ts/component';
import {
  asyncProcess,
  craftComputed,
  craftService,
  craftSleep,
  withProviders,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { reportUi } from './loading-report.style';

const yesterday = [
  { channel: 'En ligne', orders: 76, revenue: 4180 },
  { channel: 'Boutique', orders: 52, revenue: 2340 },
];

const { DailyReportView, provideDailyReportView } = craftService(
  { name: 'dailyReportView', providedIn: 'toProvide' },
  function* () {
    yield* asyncProcess(
      'dailyReport',
      {
        method: (_event: MouseEvent) => ({}),
        preservePreviousValue: () => true,
        loader: function* () {
          yield* craftSleep(1250, { owner: 'daily-order-report' });
          return {
            orders: yesterday.reduce((sum, row) => sum + row.orders, 0),
            revenue: yesterday.reduce((sum, row) => sum + row.revenue, 0),
            channels: yesterday.map((row) => row.channel + ' ' + row.orders),
          };
        },
      },
      function* ({ settledState }) {
        yield* craftComputed('summary', function* () {
          const report = yield* settledState();
          return [
            report.orders + ' commandes',
            report.revenue.toLocaleString('fr-FR') + ' €',
            ...report.channels,
          ].join(' · ');
        });
      },
    );
  },
);

const activity = (label: string) =>
  span({ class: reportUi.activity }, [
    span({ class: reportUi.dot, 'aria-hidden': 'true' }, ''),
    label,
  ]);

export const loadingReport = craftComponent('loadingReport', () =>
  section({ class: reportUi.card }, [
    div({ class: reportUi.copy }, [
      heading({ class: reportUi.title }, 'Bilan de la veille'),
      div({ class: reportUi.row }, [
        div({ class: reportUi.line }, [
          asyncStateNode(DailyReportView.dailyReport, {
            idle: () =>
              span(
                { class: reportUi.detail },
                'Regroupez les ventes par canal.',
              ),
            loading: () => activity('Calcul du bilan…'),
            // A subsequent run keeps the last report in the paragraph below.
            reloading: () => activity('Nouveau calcul…'),
          }),
        ]),
        p(
          { class: reportUi.summary, 'aria-live': 'polite' },
          DailyReportView.dailyReport.summary,
        ),
      ]),
    ]),
    button(
      'generateDailyReport',
      {
        class: buttonUi.root,
        'data-variant': 'secondary',
        type: 'button',
        disabled: DailyReportView.dailyReport.isLoading,
        click: DailyReportView.dailyReport.method,
      },
      // No spinner inside the button: its width would change while the report
      // computes. The activity line above already says so.
      'Calculer le bilan',
    ),
  ]),
).pipe(withProviders(() => [provideDailyReportView()]));
