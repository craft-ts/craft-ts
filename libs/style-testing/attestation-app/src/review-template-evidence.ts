import {
  a,
  craftComponent,
  div,
  forNode,
  heading,
  li,
  ol,
  p,
  pre,
  safeUrl,
  section,
  small,
  span,
  strong,
  ul,
  type Input,
  type Output,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  deepYieldable,
  craftService,
  craftPrivate,
  craftExpose,
} from '@craft-ts/core';
import type { ReviewApiQueue } from '@craft-ts/style-testing/review';
import { conditionText, templateStatementOf } from './card-presentation';
import type { Locale } from './preferences';
import type { Messages } from './messages';
import { reviewBits, templateEvidence } from './review-card.style';

type ReviewCard = ReviewApiQueue['cards'][number];
type TemplateSourceDetail = {
  readonly subject: string;
  readonly renderSites?: readonly {
    readonly file: string;
    readonly line: number;
    readonly code: string;
  }[];
  readonly element?: {
    readonly file: string;
    readonly line: number;
    readonly code: string;
  };
  readonly method?: {
    readonly file: string;
    readonly line: number;
    readonly code: string;
  };
};
type Inputs = {
  card: Input<ReviewCard>;
  sourceDetail: Input<TemplateSourceDetail | undefined>;
  /** A generator, like every reader of the model: read it with `yield*`. */
  fileUrl: Output<
    (
      file: string | undefined,
      line?: number,
    ) => Generator<unknown, string | undefined, unknown>
  >;
  t: Input<Messages>;
  locale: Input<Locale>;
};

/** Template, removal, and source evidence for a review card. */
export const { ReviewTemplateEvidenceView, provideReviewTemplateEvidenceView } =
  craftService(
    { name: 'reviewTemplateEvidenceView', providedIn: 'toProvide' },
    function* (serviceInputs: { readonly $provided: Inputs }) {
      const inputs = serviceInputs.$provided;
      const { card, sourceDetail, fileUrl, t } = inputs;
      const effects = yield* craftComputed('effects', function* () {
        const card = yield* inputs.card();
        return card.kind === 'template' ? (card.effects ?? []) : [];
      });
      const renderSites = deepYieldable(
        yield* craftPrivate(
          craftComputed('reviewTemplateRenderSites', function* () {
            return ((yield* inputs.sourceDetail())?.renderSites ?? []).map(
              (site) => ({
                ...site,
                location: `${site.file}:${site.line}`,
              }),
            );
          }),
        ),
      );
      const elementSource = yield* craftComputed('elementSource', function* () {
        return (yield* inputs.sourceDetail())?.element;
      });
      const methodSource = yield* craftComputed('methodSource', function* () {
        return (yield* inputs.sourceDetail())?.method;
      });
      yield* craftComputed('evidenceHidden', function* () {
        const kind = (yield* inputs.card()).kind;
        return kind !== 'template' && kind !== 'removal';
      });
      yield* craftComputed('promiseHeading', function* () {
        return (yield* inputs.card()).kind === 'removal'
          ? (yield* inputs.t()).removedPromise
          : (yield* inputs.t()).currentPromise;
      });
      yield* craftComputed('templateWhenHidden', function* () {
        const card = yield* inputs.card();
        return card.kind !== 'template' || !card.conditions?.length;
      });
      yield* craftComputed('templateWhenText', function* () {
        const card = yield* inputs.card();
        return card.kind === 'template'
          ? (yield* inputs.t()).templateWhen(
              conditionText(card.conditions ?? [], yield* inputs.t()),
            )
          : '';
      });
      yield* craftComputed('statementText', function* () {
        const card = yield* inputs.card();
        if (card.kind === 'template') {
          return templateStatementOf(
            card.statementParts,
            card.statement,
            yield* inputs.t(),
            yield* inputs.locale(),
          );
        }
        if (card.kind === 'removal') {
          const proof = card.previousEvidence;
          return proof
            ? `${proof.element ?? 'template'}${proof.elementName ? ` "${proof.elementName}"` : ''} → ${proof.target}`
            : (yield* inputs.t()).previousUnavailable;
        }
        return '';
      });
      yield* craftComputed('effectsHidden', function* () {
        return (yield* effects()).length === 0;
      });
      yield* craftComputed('templateSourceHidden', function* () {
        const card = yield* inputs.card();
        const detail = yield* inputs.sourceDetail();
        return (
          card.kind !== 'template' ||
          detail?.subject !== card.subject ||
          !(detail.element || detail.method || detail.renderSites?.length)
        );
      });
      yield* craftComputed('renderSitesHidden', function* () {
        const detail = yield* inputs.sourceDetail();
        return (detail?.renderSites?.length ?? 0) === 0;
      });
      yield* craftComputed('elementSourceHidden', function* () {
        return !(yield* elementSource());
      });
      yield* craftComputed('elementLocation', function* () {
        const value = yield* elementSource();
        return value ? `${value.file}:${value.line}` : '';
      });
      yield* craftComputed('methodSourceHidden', function* () {
        return !(yield* methodSource());
      });
      yield* craftComputed('methodLocation', function* () {
        const value = yield* methodSource();
        return value ? `${value.file}:${value.line}` : '';
      });
      const semanticDiff = deepYieldable(
        yield* craftPrivate(
          craftComputed('semanticDiff', function* () {
            const card = yield* inputs.card();
            if (card.kind !== 'template') return [];
            const messages = yield* inputs.t();
            return card.semanticDiff.map((change) => ({
              ...change,
              line: `${messages.templateDiffField(change.field)}: ${change.before ?? messages.templateValueMissing} → ${change.after ?? messages.templateValueMissing}`,
            }));
          }),
        ),
      );
      yield* craftComputed('codeDiff', function* () {
        const card = yield* inputs.card();
        if (card.kind !== 'template') return [];
        return [
          ...card.codeDiff.removed.map((change) => ({
            line: `− ${change.leaf}`,
          })),
          ...card.codeDiff.added.map((change) => ({
            line: `+ ${change.leaf}`,
          })),
          ...card.codeDiff.changed.map((change) => ({
            line: `~ ${change.leaf}`,
          })),
        ];
      });
      yield* craftComputed('previousEvidenceUnavailable', function* () {
        const card = yield* inputs.card();
        return (
          (card.kind === 'template' || card.kind === 'removal') &&
          card.previousEvidenceUnavailable
        );
      });
      yield* craftPrivate(
        craftComputed('previousDecision', function* () {
          return (yield* inputs.card()).previousDecision;
        }),
      );
      yield* craftComputed('previousDecisionText', function* () {
        const previous = (yield* inputs.card()).previousDecision;
        if (!previous) return '—';
        const note = previous.note ? ` — ${previous.note}` : '';
        return `${(yield* inputs.t()).previousVerdict(previous.verdict)} · ${previous.by} · ${previous.at}${note}`;
      });
      yield* craftExpose('card', card);
      yield* craftExpose('t', t);
      yield* craftExpose('renderSites', renderSites);
      yield* craftExpose('fileUrl', fileUrl);
      yield* craftExpose('sourceDetail', sourceDetail);
      yield* craftExpose('semanticDiff', semanticDiff);
    },
  );

export const ReviewTemplateEvidence = craftComponent(
  'ReviewTemplateEvidence',
  function* (inputs: Inputs) {
    const { card, t, fileUrl, sourceDetail } = inputs;
    return section(
      {
        class: templateEvidence.root,
        'data-reviewKind': function* () {
          return (yield* card()).kind;
        },
        hidden: function* () {
          return yield* (yield* ReviewTemplateEvidenceView()).evidenceHidden();
        },
      },
      [
        heading(function* () {
          return yield* (yield* ReviewTemplateEvidenceView()).promiseHeading();
        }),
        p(
          {
            class: templateEvidence.statement,
            'data-testid': 'template-statement',
          },
          [
            span(
              {
                class: reviewBits.dim,
                'data-testid': 'template-when',
                hidden: function* () {
                  return yield* (yield* ReviewTemplateEvidenceView()).templateWhenHidden();
                },
              },
              function* () {
                return yield* (yield* ReviewTemplateEvidenceView()).templateWhenText();
              },
            ),
            strong(function* () {
              return yield* (yield* ReviewTemplateEvidenceView()).statementText();
            }),
          ],
        ),
        section(
          {
            class: reviewBits.dim,
            'data-testid': 'template-effects',
            hidden: function* () {
              return yield* (yield* ReviewTemplateEvidenceView()).effectsHidden();
            },
          },
          [
            strong(function* () {
              return (yield* t()).templateEffects;
            }),
            ol(
              { class: templateEvidence.effects },
              forNode(
                function* () {
                  return yield* (yield* ReviewTemplateEvidenceView()).effects();
                },
                {
                  track: (effect, index) => `${index}:${effect}`,
                },
                (effect) => li({ class: reviewBits.code }, effect),
              ),
            ),
          ],
        ),
        section(
          {
            class: templateEvidence.source,
            'data-testid': 'template-source',
            hidden: function* () {
              return yield* (yield* ReviewTemplateEvidenceView()).templateSourceHidden();
            },
          },
          [
            section(
              {
                class: templateEvidence.sourceSection,
                hidden: function* () {
                  return yield* (yield* ReviewTemplateEvidenceView()).renderSitesHidden();
                },
              },
              [
                strong(function* () {
                  return (yield* t()).templateRenderSource;
                }),
                forNode(
                  function* () {
                    return yield* (yield* ReviewTemplateEvidenceView()).renderSites();
                  },
                  {
                    track: (site) => `${site.file}:${site.line}`,
                  },
                  (site) =>
                    div(
                      {
                        class: templateEvidence.sourceSection,
                        'data-testid': 'template-source-site',
                      },
                      [
                        small(
                          {
                            class: templateEvidence.sourceLocation,
                          },
                          function* () {
                            return (yield* site()).location;
                          },
                        ),
                        a(
                          'renderSite',
                          {
                            class: reviewBits.sourceLink,
                            'data-navigation': 'external',
                            'data-testid': 'source-link',
                            href: function* () {
                              return safeUrl(
                                (yield* fileUrl(
                                  (yield* site()).file,
                                  (yield* site()).line,
                                )) ?? '',
                              );
                            },
                            hidden: function* () {
                              return (
                                (yield* fileUrl(
                                  (yield* site()).file,
                                  (yield* site()).line,
                                )) === undefined
                              );
                            },
                          },
                          function* () {
                            return (yield* t()).openInIde;
                          },
                        ),
                        pre(
                          {
                            class: templateEvidence.sourceCode,
                          },
                          function* () {
                            return (yield* site()).code;
                          },
                        ),
                      ],
                    ),
                ),
              ],
            ),
            section(
              {
                class: templateEvidence.sourceSection,
                hidden: function* () {
                  return yield* (yield* ReviewTemplateEvidenceView()).elementSourceHidden();
                },
              },
              [
                strong(function* () {
                  return (yield* t()).templateElementSource;
                }),
                small({ class: templateEvidence.sourceLocation }, function* () {
                  return yield* (yield* ReviewTemplateEvidenceView()).elementLocation();
                }),
                a(
                  'elementSource',
                  {
                    class: reviewBits.sourceLink,
                    'data-navigation': 'external',
                    'data-testid': 'source-link',
                    href: function* () {
                      const value =
                        yield* (yield* ReviewTemplateEvidenceView()).elementSource();
                      return safeUrl(
                        (yield* fileUrl(value?.file, value?.line)) ?? '',
                      );
                    },
                    hidden: function* () {
                      const value =
                        yield* (yield* ReviewTemplateEvidenceView()).elementSource();
                      return (
                        (yield* fileUrl(value?.file, value?.line)) === undefined
                      );
                    },
                  },
                  function* () {
                    return (yield* t()).openInIde;
                  },
                ),
                pre({ class: templateEvidence.sourceCode }, function* () {
                  return (yield* sourceDetail())?.element?.code ?? '';
                }),
              ],
            ),
            section(
              {
                class: templateEvidence.sourceSection,
                hidden: function* () {
                  return yield* (yield* ReviewTemplateEvidenceView()).methodSourceHidden();
                },
              },
              [
                strong(function* () {
                  return (yield* t()).templateMethodSource;
                }),
                small({ class: templateEvidence.sourceLocation }, function* () {
                  return yield* (yield* ReviewTemplateEvidenceView()).methodLocation();
                }),
                a(
                  'methodSource',
                  {
                    class: reviewBits.sourceLink,
                    'data-navigation': 'external',
                    'data-testid': 'source-link',
                    href: function* () {
                      const value =
                        yield* (yield* ReviewTemplateEvidenceView()).methodSource();
                      return safeUrl(
                        (yield* fileUrl(value?.file, value?.line)) ?? '',
                      );
                    },
                    hidden: function* () {
                      const value =
                        yield* (yield* ReviewTemplateEvidenceView()).methodSource();
                      return (
                        (yield* fileUrl(value?.file, value?.line)) === undefined
                      );
                    },
                  },
                  function* () {
                    return (yield* t()).openInIde;
                  },
                ),
                pre({ class: templateEvidence.sourceCode }, function* () {
                  return (yield* sourceDetail())?.method?.code ?? '';
                }),
              ],
            ),
          ],
        ),
        ul(
          {
            class: reviewBits.list,
            'data-testid': 'template-diff',
          },
          forNode(
            function* () {
              return yield* (yield* ReviewTemplateEvidenceView()).semanticDiff();
            },
            { track: (change) => change.field },
            (change) =>
              li({ class: reviewBits.code }, function* () {
                return (yield* change()).line;
              }),
          ),
        ),
        p(
          {
            class: reviewBits.dim,
            hidden: function* () {
              return (
                (yield* (yield* ReviewTemplateEvidenceView()).previousEvidenceUnavailable()) ===
                false
              );
            },
          },
          function* () {
            return (yield* t()).previousUnavailable;
          },
        ),
        heading(function* () {
          return (yield* t()).previousDecisionLabel;
        }),
        p(function* () {
          return yield* (yield* ReviewTemplateEvidenceView()).previousDecisionText();
        }),
        heading(function* () {
          return (yield* t()).codeChange;
        }),
        ul(
          { class: reviewBits.list },
          forNode(
            function* () {
              return yield* (yield* ReviewTemplateEvidenceView()).codeDiff();
            },
            { track: (change) => change.line },
            (change) =>
              li({ class: reviewBits.code }, function* () {
                return (yield* change()).line;
              }),
          ),
        ),
      ],
    );
  },
).pipe(withProviders((inputs) => [provideReviewTemplateEvidenceView(inputs)]));
