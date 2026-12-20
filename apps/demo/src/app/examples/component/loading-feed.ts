import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  li,
  section,
  span,
  ul,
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
import { example } from '../shared/example.style';
import { feedUi } from './loading-feed.style';

const pageSize = 4;
const events = [
  { time: '14:32', label: 'Paiement reçu · Commande n° 4821' },
  { time: '14:18', label: 'Étiquette créée · Commande n° 4820' },
  { time: '14:06', label: 'Colis expédié · Commande n° 4819' },
  { time: '13:47', label: 'Paiement reçu · Commande n° 4818' },
  { time: '13:22', label: 'Colis expédié · Commande n° 4817' },
  { time: '13:05', label: 'Retrait en boutique · Commande n° 4816' },
  { time: '12:48', label: 'Livraison confirmée · Commande n° 4803' },
  { time: '12:15', label: 'Colis expédié · Commande n° 4815' },
  { time: '11:54', label: 'Retrait en boutique · Commande n° 4814' },
  { time: '11:28', label: 'Colis expédié · Commande n° 4813' },
  { time: '10:51', label: 'Livraison confirmée · Commande n° 4798' },
  { time: '10:34', label: 'Paiement reçu · Commande n° 4812' },
];

const { LoadingFeedView, provideLoadingFeedView } = craftService(
  { name: 'loadingFeedView', providedIn: 'toProvide' },
  function* () {
    const activityLimit = yield* state(
      'activityLimit',
      pageSize,
      function* ({ update }) {
        const nextLimit = (limit: number) =>
          Math.min(limit + pageSize, events.length);
        yield* craftMethod('more', () => update(nextLimit));
        yield* craftMethod('atEnd', () => update(nextLimit));
      },
    );
    const activityFeed = yield* query(
      'activityFeed',
      {
        params: function* () {
          return yield* activityLimit();
        },
        preservePreviousValue: () => true,
        loader: function* ({ params }) {
          yield* craftSleep(800);
          return events.slice(0, params);
        },
      },
      function* ({ settledState }) {
        yield* craftComputed('hasOlderEvents', function* () {
          return (yield* settledState()).length < events.length;
        });
      },
    );
    yield* craftMethod(
      'scrollActivity',
      function* ({ currentTarget }: { currentTarget: HTMLDivElement }) {
        const { scrollHeight, scrollTop, clientHeight } = currentTarget;
        if (
          scrollTop > 0 &&
          scrollHeight - scrollTop - clientHeight <= 2 &&
          !(yield* activityFeed.isLoading())
        ) {
          yield* activityLimit.atEnd();
        }
      },
    );
  },
);

const activity = (message: string) =>
  span({ class: feedUi.activity }, [
    span({ class: example.spinner, 'aria-hidden': 'true' }, ''),
    message,
  ]);

const { activityFeed, activityLimit } = LoadingFeedView;
export const loadingFeed = craftComponent('loadingFeed', () =>
  section({ class: feedUi.panel }, [
    heading({ class: feedUi.title }, 'Journal des opérations'),
    div(
      'activityScroll',
      {
        class: feedUi.viewport,
        role: 'region',
        'aria-label': 'Historique des opérations',
        tabIndex: 0,
        scroll: LoadingFeedView.scrollActivity,
      },
      ul(
        { class: feedUi.list },
        forNode(
          activityFeed.settledValue,
          { track: (event) => event.time, empty: () => li('Aucune opération') },
          (event) =>
            li({ class: feedUi.row }, [
              span({ class: feedUi.time }, function* () {
                return (yield* event()).time;
              }),
              span(function* () {
                return (yield* event()).label;
              }),
            ]),
        ),
      ),
    ),
    div({ class: feedUi.footer }, [
      // The button comes first so that the feedback, which comes and goes
      // after it, never pushes it.
      ifNode(
        'olderEvents',
        activityFeed.hasOlderEvents,
        () =>
          button(
            'loadMoreActivity',
            {
              type: 'button',
              class: buttonUi.root,
              'data-variant': 'secondary',
              disabled: activityFeed.isLoading,
              click: activityLimit.more,
            },
            'Afficher les opérations précédentes',
          ),
        () => span({ class: feedUi.time }, 'Début du journal'),
      ),
      div({ class: feedUi.status }, [
        asyncStateNode(activityFeed, {
          loading: () => activity('Chargement du journal…'),
          reloading: () => activity('Chargement des opérations précédentes…'),
        }),
      ]),
    ]),
  ]),
).pipe(withProviders(() => [provideLoadingFeedView()]));
