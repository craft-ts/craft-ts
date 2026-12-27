import {
  asyncStateNode,
  button,
  craftComponent,
  details,
  div,
  forNode,
  heading,
  li,
  noFeedback,
  ol,
  p,
  pre,
  span,
  summary,
  ul,
} from '@craft-ts/component';
import { CraftRouter } from '@craft-ts/core';
import { badgeUi, buttonUi } from '@craft-ts/ui/style';
import {
  ResumeThread,
  type ResumeMessage,
} from '../../../shared/data-access/resume-thread.service';
import { ReplaySession } from '../../../shared/state/replay-session';
import {
  SessionArchive,
  type ResumeCheckpointSummary,
  type ResumeRecipeSummary,
} from '../../../shared/data-access/session-archive.service';
import { ui } from '../../../shared/ui/dashboard.style';
import { i18n } from '../../../shared/util/catalog';
import { openLinkedTab } from '../../../shared/util/replay-browser';
import {
  RECIPE_RUN_STATUS,
  RECIPE_VALIDATION_LABEL,
  recipeName,
  recipeValidationTone,
} from '../../../shared/util/session-lineage';
import { copyResumePrompt } from '../resume-prompt';
import { ReplayResumesViewModel } from './replay-resumes-view-model.service';

const KIND_LABELS: Readonly<Record<ResumeMessage['kind'], string>> = {
  step: 'Étape',
  question: 'Question',
  handoff: 'À vous',
  done: 'Terminé',
  reply: 'Réponse',
};

const timeLabel = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const dayLabel = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function messageMeta(message: ResumeMessage): string {
  const who = message.from === 'ai' ? 'IA' : 'Vous';
  return `${who} · ${KIND_LABELS[message.kind]} · ${timeLabel.format(new Date(message.at))}`;
}

function momentLabel(beforeSequence: number | undefined): string {
  return beforeSequence === undefined
    ? i18n.t('momentEndOfRecording')
    : i18n.t('momentBeforeEvent', { count: beforeSequence });
}

function checkpointMeta(checkpoint: ResumeCheckpointSummary): string {
  return [
    momentLabel(checkpoint.beforeSequence),
    ...(checkpoint.route ? [checkpoint.route.split('?')[0] ?? ''] : []),
    checkpoint.expired
      ? i18n.t('checkpointExpired')
      : i18n.t('checkpointValidUntil', {
          date: dayLabel.format(new Date(checkpoint.expiresAt)),
        }),
  ].join(' · ');
}

function recipeRunSummary(recipe: ResumeRecipeSummary): string {
  const latest = recipe.runs[0];
  return [
    momentLabel(recipe.beforeSequence),
    i18n.t('runCount', { count: recipe.runs.length }),
    ...(latest
      ? [
          i18n.t('recipeLatestRun', {
            detail: RECIPE_RUN_STATUS[latest.status] ?? latest.status,
          }),
        ]
      : []),
  ].join(' · ');
}

/**
 * Everything the guided resume left on this recording, in the order a person
 * meets it: the request in flight and what the agent says about it, then the
 * points it froze, the recipes it wrote, and the sessions those runs recorded.
 */
export const ReplayResumes = craftComponent('ReplayResumes', function* () {
  // How it works, once: open while nothing exists yet, folded after.
  const howItWorks = details(
    {
      class: ui.howTo,
      open: function* () {
        return yield* (yield* ReplayResumesViewModel()).nothingYet();
      },
    },
    [
      summary('Comment fonctionne une reprise ?'),
      ol({ class: ui.howToSteps }, [
        li(
          'Placez le replay au moment voulu, puis « Reprendre ici » et dites ce que vous cherchez.',
        ),
        li(
          'Un agent IA rouvre l’application à ce moment, avec de vraies données. Il vous demande la main seulement pour un secret (connexion…).',
        ),
        li(
          'Il laisse un point de reprise, réutilisable quelques jours, et souvent une recette pour y revenir plus tard.',
        ),
      ]),
    ],
  );

  // The request just sent from here: the sentence for the agent, kept in
  // view in case the copy did not reach the clipboard.
  const request = div(
    {
      class: ui.sideCard,
      'data-lab': 'resume-requested',
      hidden: function* () {
        return (
          (yield* (yield* ReplayResumesViewModel()).noticeHere()) === undefined
        );
      },
    },
    [
      heading({ class: ui.sideSectionTitle }, i18n.t('copy.copy100')),
      p({ class: ui.lede }, function* () {
        return (yield* (yield* ReplayResumesViewModel()).noticeHere())
          ?.appTabOpened
          ? i18n.t('copy.copy101')
          : i18n.t('copy.copy102');
      }),
      details([
        summary('Voir le prompt copié'),
        pre({ class: ui.code, 'data-lab': 'resume-prompt' }, function* () {
          return (
            (yield* (yield* ReplayResumesViewModel()).noticeHere())?.prompt ??
            ''
          );
        }),
      ]),
      div({ class: ui.gapActions }, [
        button(
          'copyResumePromptAgain',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'primary',
            click: function* () {
              const prompt =
                (yield* (yield* ReplayResumesViewModel()).noticeHere())
                  ?.prompt ?? '';
              yield* copyResumePrompt(prompt);
            },
          },
          i18n.t('copy.copy103'),
        ),
        button(
          'openResumeAppTab',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            hidden: function* () {
              return !(yield* (yield* ReplayResumesViewModel()).noticeHere())
                ?.appUrl;
            },
            click: function* () {
              const href =
                (yield* (yield* ReplayResumesViewModel()).noticeHere())?.appUrl;
              if (href) openLinkedTab(href);
            },
          },
          i18n.t('copy.copy104'),
        ),
        button(
          'dismissResumeNotice',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'link',
            click: function* () {
              (yield* SessionArchive()).resumeNotice.dismiss();
            },
          },
          i18n.t('copy.copy105'),
        ),
      ]),
    ],
  );

  const thread = div(
    {
      class: ui.sideSection,
      hidden: function* () {
        return yield* (yield* ReplayResumesViewModel()).hasNoMessages();
      },
    },
    [
      heading({ class: ui.sideSectionTitle }, i18n.t('copy.copy106')),
      ul(
        { class: ui.events, 'data-lab': 'resume-thread' },
        forNode(
          function* () {
            return yield* (yield* ReplayResumesViewModel()).messages();
          },
          { track: (message) => message.id },
          (message) =>
            li(
              {
                class: ui.event,
                'data-from': function* () {
                  const messageItem = yield* message();
                  return messageItem.from;
                },
              },
              [
                div({ class: ui.eventInfo }, [
                  span({ class: ui.eventName }, function* () {
                    const messageItem = yield* message();
                    return messageItem.text;
                  }),
                  span({ class: ui.eventMeta }, function* () {
                    const messageItem = yield* message();
                    return messageMeta(messageItem);
                  }),
                ]),
              ],
            ),
        ),
      ),
    ],
  );

  const points = div(
    {
      class: ui.sideSection,
      hidden: function* () {
        return (
          (yield* (yield* ReplayResumesViewModel()).checkpointCount()) === 0
        );
      },
    },
    [
      heading({ class: ui.sideSectionTitle }, function* () {
        return i18n.t('checkpointCount', {
          count: yield* (yield* ReplayResumesViewModel()).checkpointCount(),
        });
      }),
      ul(
        { class: ui.events, 'data-lab': 'resume-checkpoints' },
        forNode(
          function* () {
            return yield* (yield* ReplayResumesViewModel()).checkpoints();
          },
          { track: (checkpoint) => checkpoint.id },
          (checkpoint) =>
            li({ class: ui.event }, [
              div({ class: ui.eventInfo }, [
                span({ class: ui.eventName }, function* () {
                  const item = yield* checkpoint();
                  return item.label ?? item.goal ?? i18n.t('copy.copy107');
                }),
                span({ class: ui.eventMeta }, function* () {
                  const checkpointItem = yield* checkpoint();
                  return checkpointMeta(checkpointItem);
                }),
              ]),
              button(
                'seekToCheckpoint',
                {
                  type: 'button',
                  class: [buttonUi.root, ui.inlineAction],
                  'data-variant': 'link',
                  'data-lab': 'seek-to-checkpoint',
                  'data-tooltip':
                    'Place le replay juste avant l’événement de ce point.',
                  click: function* () {
                    const checkpointItem = yield* checkpoint();
                    (yield* ReplaySession()).seekReplayBeforeSequence(
                      checkpointItem.beforeSequence,
                    );
                  },
                },
                i18n.t('copy.copy108'),
              ),
            ]),
        ),
      ),
    ],
  );

  const recipeList = div(
    {
      class: ui.sideSection,
      hidden: function* () {
        return (yield* (yield* ReplayResumesViewModel()).recipeCount()) === 0;
      },
    },
    [
      heading({ class: ui.sideSectionTitle }, function* () {
        return i18n.t('recipeCount', {
          count: yield* (yield* ReplayResumesViewModel()).recipeCount(),
        });
      }),
      ul(
        { class: ui.events, 'data-lab': 'resume-recipes' },
        forNode(
          function* () {
            return yield* (yield* ReplayResumesViewModel()).recipes();
          },
          { track: (recipe) => recipe.id },
          (recipe) =>
            li(
              { class: ui.linkItem },
              button(
                'openSessionRecipe',
                {
                  type: 'button',
                  class: ui.listLink,
                  'data-lab': 'session-recipe',
                  click: function* () {
                    const recipeItem = yield* recipe();
                    yield* CraftRouter.navigate({
                      to: 'recipes/:recipeId',
                      params: { recipeId: recipeItem.id },
                    });
                  },
                },
                [
                  span({ class: ui.listLinkTitle }, [
                    span(function* () {
                      const recipeItem = yield* recipe();
                      // oxlint-disable-next-line craft-ts/require-i18n-text -- recipeName is the name or goal the user typed
                      return recipeName(recipeItem);
                    }),
                    span(
                      {
                        class: badgeUi.root,
                        'data-tone': function* () {
                          const recipeItem = yield* recipe();
                          return recipeValidationTone(
                            recipeItem.validation.status,
                          );
                        },
                      },
                      function* () {
                        const recipeItem = yield* recipe();
                        return RECIPE_VALIDATION_LABEL[
                          recipeItem.validation.status
                        ];
                      },
                    ),
                  ]),
                  span({ class: ui.eventMeta }, function* () {
                    const recipeItem = yield* recipe();
                    return recipeRunSummary(recipeItem);
                  }),
                ],
              ),
            ),
        ),
      ),
    ],
  );

  const derivedList = div(
    {
      class: ui.sideSection,
      hidden: function* () {
        return (
          (yield* (yield* ReplayResumesViewModel()).derivedSessionCount()) === 0
        );
      },
    },
    [
      heading({ class: ui.sideSectionTitle }, function* () {
        return i18n.t('derivedFromThisCount', {
          count: yield* (yield* ReplayResumesViewModel()).derivedSessionCount(),
        });
      }),
      ul(
        { class: ui.events, 'data-lab': 'derived-sessions' },
        forNode(
          function* () {
            return yield* (yield* ReplayResumesViewModel()).derived();
          },
          { track: (item) => item.session.id },
          (item) =>
            li(
              { class: ui.linkItem },
              button(
                'openDerivedSession',
                {
                  type: 'button',
                  class: ui.listLink,
                  'data-lab': 'derived-session',
                  click: function* () {
                    const itemItem = yield* item();
                    yield* CraftRouter.navigate({
                      to: 'sessions/:sessionId',
                      params: { sessionId: itemItem.session.id },
                    });
                  },
                },
                [
                  span({ class: ui.listLinkTitle }, function* () {
                    const { createdAtLabel } = yield* item();
                    return createdAtLabel;
                  }),
                  span({ class: ui.eventMeta }, function* () {
                    const { session: saved, resumeDescription } = yield* item();
                    return [
                      saved.resume?.kind === 'guided-resume'
                        ? i18n.t('resumeGuided')
                        : i18n.t('resumeRecipe', {
                            name: resumeDescription ?? '?',
                          }),
                      ...(saved.resume?.beforeSequence === undefined
                        ? []
                        : [momentLabel(saved.resume.beforeSequence)]),
                      i18n.t('eventCount', { count: saved.eventCount }),
                      ...(saved.status === 'interrupted'
                        ? [i18n.t('resumeInterrupted')]
                        : saved.status === 'recording'
                          ? [i18n.t('resumeRecording')]
                          : []),
                    ].join(' · ');
                  }),
                ],
              ),
            ),
        ),
      ),
    ],
  );

  return div({ class: ui.sideBody }, [
    div({ class: ui.scroll }, [
      div({ class: ui.sideStack }, [
        // The thread is read again every few seconds: its section stays hidden
        // until the first message, and a refresh keeps the messages in place.
        asyncStateNode(ResumeThread.thread, {
          busy: noFeedback(
            'The thread section is hidden until the first message, and the polling refresh keeps the messages on screen.',
          ),
        }),
        request,
        thread,
        points,
        recipeList,
        derivedList,
        howItWorks,
      ]),
    ]),
  ]);
});
