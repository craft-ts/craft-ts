import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  heading,
  headingSection,
  noFeedback,
  p,
  section,
  span,
  strong,
} from '@craft-ts/component';
import {
  craftComputed,
  craftMethod,
  craftService,
  craftSleep,
  query,
  state,
  withProviders,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { lab } from './loading-lab.style';
import { loadingExport } from './loading-export';
import { loadingFeed } from './loading-feed';
import { loadingOrders } from './loading-orders';
import { timing } from './loading-timing.style';
import { loadingTiming } from './loading-timing';
import { loadingReport } from './loading-report';

const { LoadingLabView, provideLoadingLabView } = craftService(
  { name: 'loadingLabView', providedIn: 'toProvide' },
  function* () {
    const dashboardRevision = yield* state(
      'dashboardRevision',
      0,
      function* ({ update }) {
        yield* craftMethod('refresh', () => update((n) => n + 1));
      },
    );
    yield* query(
      'dailySales',
      {
        params: function* () {
          return yield* dashboardRevision();
        },
        preservePreviousValue: () => true,
        loader: function* ({ params }) {
          yield* craftSleep(450);
          return { euros: 10656 + params * 72 };
        },
      },
      function* ({ settledState }) {
        yield* craftComputed('salesLabel', function* () {
          return (yield* settledState()).euros.toLocaleString('fr-FR') + ' €';
        });
      },
    );
    yield* query(
      'dailyVolume',
      {
        params: function* () {
          return yield* dashboardRevision();
        },
        preservePreviousValue: () => true,
        loader: function* ({ params }) {
          yield* craftSleep(1450);
          return { count: 148 + params };
        },
      },
      function* ({ settledState }) {
        yield* craftComputed('volumeLabel', function* () {
          return (yield* settledState()).count + ' commandes';
        });
      },
    );
    yield* query(
      'packingEstimate',
      {
        params: function* () {
          return yield* dashboardRevision();
        },
        preservePreviousValue: () => true,
        loader: function* ({ params }) {
          yield* craftSleep(850);
          return { minutes: [24, 21, 23][params % 3] };
        },
      },
      function* ({ settledState }) {
        yield* craftComputed('estimateLabel', function* () {
          return (yield* settledState()).minutes + ' min';
        });
      },
    );
  },
);

const { dailySales, dailyVolume, packingEstimate } = LoadingLabView;
const salesActivity = (label: string) =>
  div([
    span({ class: lab.status }, label),
    div({ class: [timing.track, lab.activityTrack], 'aria-hidden': 'true' }, [
      div({ class: timing.bar }),
    ]),
  ]);

export const loadingLab = craftComponent('loadingLab', () =>
  section({ class: lab.page }, [
    div({ class: lab.toolbar }, [
      heading('Activité du jour'),
      button(
        'refreshDashboard',
        {
          type: 'button',
          class: buttonUi.root,
          disabled: dailyVolume.isLoading,
          click: LoadingLabView.dashboardRevision.refresh,
        },
        'Actualiser les chiffres',
      ),
    ]),
    div([
      p(
        { class: lab.muted },
        'Données simulées · Lancez plusieurs actions en parallèle pour comparer les délais.',
      ),
      div({ class: lab.statusLine }, [
        asyncStateNode([dailySales, dailyVolume], {
          loading: () => salesActivity('Chargement des ventes…'),
          reloading: () => salesActivity('Actualisation des ventes…'),
        }),
      ]),
    ]),
    div({ class: lab.metrics }, [
      div({ class: lab.card }, [
        span({ class: lab.muted }, 'Chiffre d’affaires'),
        strong({ class: lab.value }, dailySales.salesLabel),
        span({ class: lab.muted }, 'Ventes en ligne et en boutique'),
      ]),
      div({ class: lab.card }, [
        span({ class: lab.muted }, 'Volume'),
        strong({ class: lab.value }, dailyVolume.volumeLabel),
        span({ class: lab.muted }, 'Depuis minuit'),
      ]),
      div({ class: lab.card }, [
        span({ class: lab.muted }, 'Préparation estimée'),
        div({ class: [lab.value, lab.estimate] }, [
          asyncStateNode(packingEstimate, {
            loading: () => span({ class: lab.status }, 'Estimation…'),
            reloading: noFeedback(
              'La dernière estimation reste utilisable pendant le recalcul.',
            ),
          }),
          strong(packingEstimate.estimateLabel),
        ]),
        span({ class: lab.muted }, 'Actualisation silencieuse'),
      ]),
    ]),
    headingSection([loadingTiming()]),
    headingSection([loadingOrders()]),
    headingSection([loadingReport()]),
    headingSection([loadingExport()]),
    headingSection([loadingFeed()]),
  ]),
).pipe(withProviders(() => [provideLoadingLabView()]));

export default loadingLab;
