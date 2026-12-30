import { i18n } from '../../../shared/util/catalog';
import {
  button,
  content,
  craftComponent,
  div,
  heading,
  input,
  option,
  p,
  renderContent,
  select,
  type ContentSlot,
  type Input,
} from '@craft-ts/component';
import { buttonUi } from '@craft-ts/ui/style';
import { ui } from '../../../shared/ui/dashboard.style';
import { ReplaySession } from '../../../shared/state/replay-session';
import {
  environmentWarning,
  ReplayState,
  startMode,
  status,
  targetUrl,
} from '../../../shared/state/replay-state';
import { ReplayDetailsViewModel } from './replay-details-view-model.service';

/** One line of the details: what it is, and the value read for it. */
const ReplayFact = craftComponent(
  'ReplayFact',
  (inputs: {
    readonly name: Input<string>;
    readonly hook: Input<string | undefined>;
    readonly body: ContentSlot;
  }) =>
    div({ class: ui.fact }, [
      p({ class: ui.factLabel }, inputs.name),
      p(
        { class: ui.factValue, 'data-lab': inputs.hook },
        renderContent(inputs.body),
      ),
    ]),
);

/** The details of the open session, and where its replay starts from. */
export const ReplayDetails = craftComponent('ReplayDetails', function* () {
  const target = div([
    p({ class: ui.fieldLabel }, i18n.t('copy.copy046')),
    input('targetUrl', {
      class: ui.fieldInput,
      type: 'url',
      value: targetUrl,
      *input(event) {
        (yield* ReplayState()).imperative.setStates({
          targetUrl: event.currentTarget.value,
        });
      },
      change: function* () {
        (yield* ReplaySession()).scheduleReplayPreparation();
      },
      'aria-label': i18n.t('copy.copy047'),
    }),
  ]);

  const start = div([
    p({ class: ui.fieldLabel }, i18n.t('copy.copy048')),
    select(
      'startMode',
      {
        class: ui.tabSelect,
        value: startMode,
        *change(event) {
          (yield* ReplayState()).imperative.setStates({
            startMode:
              event.currentTarget.value === 'snapshot' ? 'snapshot' : 'url',
          });
          (yield* ReplaySession()).scheduleReplayPreparation();
        },
        'aria-label': i18n.t('copy.copy049'),
      },
      [
        option({ value: 'url' }, i18n.t('copy.copy050')),
        option({ value: 'snapshot' }, i18n.t('copy.copy051')),
      ],
    ),
  ]);

  const exportButton = button(
    'export',
    {
      type: 'button',
      class: buttonUi.root,
      'data-variant': 'secondary',
      'aria-description':
        'Exporte la session de diagnostic capturée par l’application cible, l’ajoute au dashboard et télécharge un fichier JSON.',
      'data-tooltip':
        'Récupère la session de diagnostic de l’application cible, l’ajoute au dashboard et télécharge le JSON.',
      click: function* () {
        (yield* ReplaySession()).exportTarget();
      },
    },
    i18n.t('copy.copy052'),
  );

  const environment = p(
    {
      class: ui.dialogNote,
      'data-lab': 'environment-warning',
      hidden: function* () {
        return yield* (yield* ReplayDetailsViewModel()).environmentWarningHidden();
      },
      role: 'status',
    },
    environmentWarning,
  );

  return div({ class: ui.sideBody }, [
    div({ class: ui.scroll }, [
      div({ class: ui.sideStack, 'data-lab': 'left' }, [
        div({ class: ui.sideSection }, [
          heading({ class: ui.sideSectionTitle }, i18n.t('copy.copy053')),
          ReplayFact({
            name: 'Page de départ',
            hook: undefined,
            body: content(
              () =>
                function* () {
                  return yield* (yield* ReplayDetailsViewModel()).sessionStartUrl();
                },
            ),
          }),
          ReplayFact({
            name: 'Contenu',
            hook: undefined,
            body: content(
              () =>
                function* () {
                  return yield* (yield* ReplayDetailsViewModel()).recordingLabel();
                },
            ),
          }),
          ReplayFact({
            name: 'Fenêtre',
            hook: 'viewport-caption',
            body: content(
              () =>
                function* () {
                  return yield* (yield* ReplayDetailsViewModel()).viewportLabel();
                },
            ),
          }),
          environment,
        ]),
        div({ class: ui.sideSection }, [
          heading({ class: ui.sideSectionTitle }, i18n.t('copy.copy054')),
          ReplayFact({
            name: 'État',
            hook: 'status',
            body: content(() => status),
          }),
          target,
          start,
          p({ class: ui.lede }, i18n.t('copy.copy055')),
          div([exportButton]),
        ]),
      ]),
    ]),
  ]);
});
