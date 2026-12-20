import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  heading,
  ifNode,
  p,
  section,
  span,
  strong,
} from '@craft-ts/component';
import {
  asyncProcess,
  craftComputed,
  craftService,
  craftSleep,
  withProviders,
} from '@craft-ts/core';
import {
  concat,
  concatMap,
  ignoreElements,
  map,
  of,
  streamSignal,
  switchMap,
  timer,
  toChanges,
} from '@craft-ts/stream';
import { buttonUi } from '@craft-ts/ui/style';
import { lab } from './loading-lab.style';
import { timing } from './loading-timing.style';

const { DeliveryLabView, provideDeliveryLabView } = craftService(
  { name: 'deliveryLabView', providedIn: 'toProvide' },
  function* () {
    const deliveryQuote = yield* asyncProcess(
      'deliveryQuote',
      {
        method: (delay: number) => delay,
        preservePreviousValue: () => true,
        loader: function* ({ params }) {
          yield* craftSleep(params);
          return {
            price:
              params === 80 ? '4,80 €' : params === 300 ? '5,10 €' : '5,60 €',
          };
        },
      },
      function* ({ settledState }) {
        yield* craftComputed('quoteLabel', function* () {
          return (yield* settledState()).price;
        });
      },
    );

    // A fast response cancels the pending timer. Hold the decorative bar,
    // never the result or the ability to launch another request.
    yield* streamSignal(
      'quoteBar',
      toChanges(deliveryQuote.isLoading).pipe(
        switchMap((busy) =>
          busy ? timer(200).pipe(map(() => true)) : of(false),
        ),
        concatMap((visible) =>
          visible
            ? concat(of(true), timer(400).pipe(ignoreElements()))
            : of(false),
        ),
      ),
    );
  },
);

const quote = DeliveryLabView.deliveryQuote;
const skeleton = () =>
  div(
    {
      class: timing.skeleton,
      'aria-hidden': 'true',
      'data-testid': 'quote-skeleton',
    },
    [div({ class: timing.beam })],
  );

export const loadingTiming = craftComponent('loadingTiming', () =>
  section({ class: lab.card, 'data-testid': 'quote-lab' }, [
    div({ class: lab.toolbar }, [
      heading({ class: timing.title }, 'Comparer les temps de réponse'),
      div({ class: timing.buttons }, [
        button(
          'quoteFast',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            disabled: quote.isLoading,
            click: function* () {
              yield* quote.method(80);
            },
          },
          '80 ms',
        ),
        button(
          'quoteShort',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            disabled: quote.isLoading,
            click: function* () {
              yield* quote.method(300);
            },
          },
          '300 ms',
        ),
        button(
          'quoteSlow',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            disabled: quote.isLoading,
            click: function* () {
              yield* quote.method(1800);
            },
          },
          '1 800 ms',
        ),
      ]),
    ]),
    p(
      { class: timing.detail },
      'Choisissez un délai pour simuler un tarif de livraison. Les trois vues reçoivent la même réponse.',
    ),
    div({ class: lab.metrics }, [
      div({ class: timing.sample }, [
        strong('Squelette immédiat'),
        div({ class: timing.output }, [
          asyncStateNode(quote, {
            idle: () => span({ class: lab.muted }, 'En attente'),
            busy: skeleton,
          }),
          ifNode(
            'showQuote',
            quote.isLoading,
            () => [],
            () => strong(quote.quoteLabel),
          ),
        ]),
        span({ class: lab.muted }, 'Remplace le prix à chaque appel.'),
      ]),
      div({ class: timing.sample }, [
        strong('Prix conservé'),
        div({ class: timing.output }, [
          asyncStateNode.observe(quote, {
            idle: () => span({ class: lab.muted }, 'En attente'),
            loading: () => span({ class: lab.muted }, 'Estimation · 5 €'),
          }),
          strong(
            { class: timing.price, observePhase: quote },
            quote.quoteLabel,
          ),
        ]),
        span({ class: lab.muted }, 'Atténue le dernier tarif connu.'),
      ]),
      div({ class: timing.sample }, [
        strong('Barre différée'),
        div({ class: timing.output }, [
          asyncStateNode.observe(quote, {
            idle: () => span({ class: lab.muted }, 'En attente'),
          }),
          strong(quote.quoteLabel),
          div(
            { class: timing.track, 'aria-hidden': 'true' },
            ifNode(
              'showQuoteBar',
              function* () {
                return (yield* DeliveryLabView.quoteBar.value()) ?? false;
              },
              () => div({ class: timing.bar, 'data-testid': 'quote-bar' }),
            ),
          ),
        ]),
        span({ class: lab.muted }, 'Après 200 ms, visible au moins 400 ms.'),
      ]),
    ]),
    div({ class: lab.statusLine, 'aria-live': 'polite' }, [
      asyncStateNode.observe(quote, {
        loading: () => span({ class: lab.status }, 'Calcul du tarif…'),
        reloading: () => span({ class: lab.status }, 'Mise à jour du tarif…'),
      }),
    ]),
  ]),
).pipe(withProviders(() => [provideDeliveryLabView()]));
