import {
  button,
  craftComponent,
  div,
  forNode,
  img,
  input,
  label,
  option,
  p,
  select,
  safeUrl,
  small,
  strong,
  textarea,
  type Input,
  type Output,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  craftMethod,
  state,
  craftService,
  craftPrivate,
  emitOutput,
} from '@craft-ts/core';
import type { ApplicationCaptureInventoryItem } from '@craft-ts/dev-tools/attestation-review';
import { applicationOverview } from './application-overview.style';

export type ApplicationVerdict = {
  readonly subjects: readonly string[];
  readonly verdict: 'ok' | 'rejected';
  readonly note: string;
};
const initialSelection = (): readonly string[] => [];
export const { ApplicationOverviewView, provideApplicationOverviewView } =
  craftService(
    { name: 'applicationOverviewView', providedIn: 'toProvide' },
    function* (serviceInputs: {
      readonly $provided: {
        readonly captures: Input<readonly ApplicationCaptureInventoryItem[]>;
        readonly decide: Output<(value: ApplicationVerdict) => void>;
        readonly inspect: Output<(subject: string) => void>;
      };
    }) {
      const inputs = serviceInputs.$provided;
      const { captures, decide, inspect } = inputs;
      const category = yield* state(
        'category',
        'happy-path',
        function* ({ set }) {
          yield* craftMethod('choose', (value: string) => set(value));
        },
      );
      const pageFilter = yield* state('pageFilter', '', function* ({ set }) {
        yield* craftMethod('choose', (value: string) => set(value));
        yield* craftMethod('chooseFromProgress', (name: string) => set(name));
      });
      const scenarioFilter = yield* state(
        'scenarioFilter',
        '',
        function* ({ set }) {
          yield* craftMethod('choose', (value: string) => set(value));
        },
      );
      const viewportFilter = yield* state(
        'viewportFilter',
        '',
        function* ({ set }) {
          yield* craftMethod('choose', (value: string) => set(value));
        },
      );
      const statusFilter = yield* state(
        'statusFilter',
        '',
        function* ({ set }) {
          yield* craftMethod('choose', (value: string) => set(value));
        },
      );
      const zoom = yield* state(
        'applicationOverviewZoom',
        'fit',
        function* ({ set }) {
          yield* craftMethod('choose', (value: string) => set(value));
        },
      );
      const imageKind = yield* state('imageKind', 'image', function* ({ set }) {
        yield* craftMethod('choose', (value: string) => set(value));
      });
      const note = yield* state(
        'applicationOverviewNote',
        '',
        function* ({ set }) {
          yield* craftMethod('write', (value: string) => set(value));
        },
      );
      const pages = yield* craftComputed('pages', function* () {
        return [...new Set((yield* captures()).map((c) => c.page))];
      });
      yield* craftComputed('scenarios', function* () {
        return [...new Set((yield* captures()).map((c) => c.scenario))];
      });
      yield* craftComputed('viewports', function* () {
        return [...new Set((yield* captures()).map((c) => c.viewport))];
      });
      const visible = yield* craftPrivate(
        craftComputed('visible', function* () {
          const kind = yield* category();
          const page = yield* pageFilter();
          const scenario = yield* scenarioFilter();
          const viewport = yield* viewportFilter();
          const status = yield* statusFilter();
          return (yield* captures()).filter(
            (c) =>
              (!kind || c.category === kind) &&
              (!page || c.page === page) &&
              (!scenario || c.scenario === scenario) &&
              (!viewport || c.viewport === viewport) &&
              (!status || c.state === status),
          );
        }),
      );
      yield* craftComputed('progress', function* () {
        const all = yield* captures();
        return `${all.filter((c) => c.state === 'current' || c.state === 'renewed').length} / ${all.length} acceptées · ${all.filter((c) => !c.image).length} manquantes · ${all.filter((c) => c.category === 'exception').length} captures d’exception`;
      });
      const selected = yield* state(
        'selected',
        initialSelection(),
        function* ({ set, state }) {
          yield* craftMethod('toggle', function* (subject: string) {
            const values = yield* state();
            return yield* set(
              values.includes(subject)
                ? values.filter((s) => s !== subject)
                : [...values, subject],
            );
          });
          yield* craftMethod('clear', () => set([]));
          yield* craftComputed('visibleSelection', function* () {
            const selection = yield* state();
            return (yield* visible())
              .filter(
                (c) =>
                  selection.includes(c.subject) &&
                  !!c.image &&
                  !c.error &&
                  ['missing', 'review'].includes(c.state),
              )
              .map((c) => c.subject);
          });
        },
      );
      yield* craftComputed('actions', function* () {
        const empty = !(yield* selected.visibleSelection()).length;
        const written = yield* note();
        return {
          disableAccept: empty,
          disableReject: empty || !written.trim(),
        };
      });
      yield* craftComputed('pageProgress', function* () {
        const all = yield* captures();
        return (yield* pages()).map((name) => {
          const entries = all.filter((c) => c.page === name);
          return {
            name,
            label: `${name} · ${entries.filter((c) => ['current', 'renewed'].includes(c.state)).length}/${entries.length}`,
          };
        });
      });
      yield* craftComputed('applicationOverviewRows', function* () {
        const selection = yield* selected();
        const kind = yield* imageKind();
        const scale = yield* zoom();
        return (yield* visible()).map((c) => {
          const hash =
            kind === 'reference'
              ? c.reference
              : kind === 'diff'
                ? c.diff
                : c.image;
          const diff = c.comparison;
          return {
            subject: c.subject,
            title: `${c.page} / ${c.label} / ${c.capture}`,
            caption: `${c.viewport} · ${c.dimensions.width} × ${c.dimensions.height} · ${c.state}`,
            selected: selection.includes(c.subject),
            disabled:
              !c.image || !!c.error || !['missing', 'review'].includes(c.state),
            comparison:
              c.error ??
              (diff
                ? `Seuil ${diff.threshold} · maximum ${diff.maxDiffPixels} pixels · ${diff.diffPixels ?? '—'} différents · ${diff.matches ? 'dans la tolérance' : 'à valider'}`
                : c.reference
                  ? 'Référence humaine disponible'
                  : 'Sans référence humaine'),
            image: hash ? `/api/evidence/${encodeURIComponent(hash)}` : '',
            imageHidden: !hash,
            alt: `${c.page}, ${c.scenario}, ${c.capture}, ${c.viewport}`,
            zoom: scale === 'actual' ? 'actual' : 'fit',
          };
        });
      });
      yield* craftMethod('submit', function* (verdict: 'ok' | 'rejected') {
        const subjects = yield* selected.visibleSelection();
        const written = yield* note();
        if (!subjects.length || (verdict === 'rejected' && !written.trim()))
          return;
        yield* emitOutput(decide, { subjects, verdict, note: written });
        yield* selected.clear();
      });
      yield* craftMethod('next', function* () {
        const capture = (yield* visible()).find(
          (c) => c.image && !c.error && ['review', 'missing'].includes(c.state),
        );
        if (capture) yield* emitOutput(inspect, capture.subject);
      });
    },
  );

export const ApplicationOverview = craftComponent(
  'ApplicationOverview',
  function* (inputs: {
    readonly captures: Input<readonly ApplicationCaptureInventoryItem[]>;
    readonly decide: Output<(value: ApplicationVerdict) => void>;
    readonly inspect: Output<(subject: string) => void>;
  }) {
    return div([
      p(
        {
          class: applicationOverview.progress,
          'data-testid': 'application-progress',
          'aria-live': 'polite',
        },
        function* () {
          return yield* (yield* ApplicationOverviewView()).progress();
        },
      ),
      div(
        { class: applicationOverview.row },
        forNode(
          function* () {
            return yield* (yield* ApplicationOverviewView()).pageProgress();
          },
          { track: (page) => page.name },
          (page) =>
            button(
              'ApplicationPageProgress',
              {
                type: 'button',
                class: applicationOverview.button,
                *click() {
                  yield* (yield* ApplicationOverviewView()).pageFilter.chooseFromProgress(
                    (yield* page()).name,
                  );
                },
              },
              function* () {
                return (yield* page()).label;
              },
            ),
        ),
      ),
      div({ class: applicationOverview.row }, [
        label({ class: applicationOverview.field }, [
          'Scénarios',
          select(
            'ApplicationCategory',
            {
              value: function* () {
                return yield* (yield* ApplicationOverviewView()).category();
              },
              *change(event) {
                yield* (yield* ApplicationOverviewView()).category.choose(
                  event.currentTarget.value,
                );
              },
            },
            [
              option({ value: 'happy-path' }, 'Happy paths'),
              option({ value: 'exception' }, 'Exceptions'),
              option({ value: '' }, 'Tous'),
            ],
          ),
        ]),
        label({ class: applicationOverview.field }, [
          'Page',
          select(
            'ApplicationPage',
            {
              value: function* () {
                return yield* (yield* ApplicationOverviewView()).pageFilter();
              },
              *change(event) {
                yield* (yield* ApplicationOverviewView()).pageFilter.choose(
                  event.currentTarget.value,
                );
              },
            },
            [
              option({ value: '' }, 'Toutes'),
              forNode(
                function* () {
                  return yield* (yield* ApplicationOverviewView()).pages();
                },
                { track: (v) => v },
                (v) => option({ value: v }, v),
              ),
            ],
          ),
        ]),
        label({ class: applicationOverview.field }, [
          'Scénario',
          select(
            'ApplicationScenario',
            {
              value: function* () {
                return yield* (yield* ApplicationOverviewView()).scenarioFilter();
              },
              *change(event) {
                yield* (yield* ApplicationOverviewView()).scenarioFilter.choose(
                  event.currentTarget.value,
                );
              },
            },
            [
              option({ value: '' }, 'Tous'),
              forNode(
                function* () {
                  return yield* (yield* ApplicationOverviewView()).scenarios();
                },
                { track: (v) => v },
                (v) => option({ value: v }, v),
              ),
            ],
          ),
        ]),
        label({ class: applicationOverview.field }, [
          'Format',
          select(
            'ApplicationViewport',
            {
              value: function* () {
                return yield* (yield* ApplicationOverviewView()).viewportFilter();
              },
              *change(event) {
                yield* (yield* ApplicationOverviewView()).viewportFilter.choose(
                  event.currentTarget.value,
                );
              },
            },
            [
              option({ value: '' }, 'Tous'),
              forNode(
                function* () {
                  return yield* (yield* ApplicationOverviewView()).viewports();
                },
                { track: (v) => v },
                (v) => option({ value: v }, v),
              ),
            ],
          ),
        ]),
        label({ class: applicationOverview.field }, [
          'État',
          select(
            'ApplicationStatus',
            {
              value: function* () {
                return yield* (yield* ApplicationOverviewView()).statusFilter();
              },
              *change(event) {
                yield* (yield* ApplicationOverviewView()).statusFilter.choose(
                  event.currentTarget.value,
                );
              },
            },
            [
              option({ value: '' }, 'Tous'),
              option({ value: 'missing' }, 'À valider / manquant'),
              option({ value: 'review' }, 'À revoir'),
              option({ value: 'current' }, 'Accepté'),
              option({ value: 'renewed' }, 'Conservé'),
            ],
          ),
        ]),
        label({ class: applicationOverview.field }, [
          'Zoom',
          select(
            'ApplicationZoom',
            {
              value: function* () {
                return yield* (yield* ApplicationOverviewView()).applicationOverviewZoom();
              },
              *change(event) {
                yield* (yield* ApplicationOverviewView()).applicationOverviewZoom.choose(
                  event.currentTarget.value,
                );
              },
            },
            [
              option({ value: 'fit' }, 'Ajusté'),
              option({ value: 'actual' }, 'Taille réelle'),
            ],
          ),
        ]),
        label({ class: applicationOverview.field }, [
          'Image',
          select(
            'ApplicationImage',
            {
              value: function* () {
                return yield* (yield* ApplicationOverviewView()).imageKind();
              },
              *change(event) {
                yield* (yield* ApplicationOverviewView()).imageKind.choose(
                  event.currentTarget.value,
                );
              },
            },
            [
              option({ value: 'image' }, 'Capture courante'),
              option({ value: 'reference' }, 'Référence humaine'),
              option({ value: 'diff' }, 'Différences'),
            ],
          ),
        ]),
      ]),
      div({ class: applicationOverview.row }, [
        label({ class: applicationOverview.field }, [
          'Commentaire',
          textarea('ApplicationComment', {
            class: applicationOverview.comment,
            'aria-label': 'Commentaire',
            value: function* () {
              return yield* (yield* ApplicationOverviewView()).applicationOverviewNote();
            },
            *input(event) {
              yield* (yield* ApplicationOverviewView()).applicationOverviewNote.write(
                event.currentTarget.value,
              );
            },
          }),
        ]),
        button(
          'AcceptApplicationSelection',
          {
            type: 'button',
            class: applicationOverview.button,
            disabled: function* () {
              return (yield* (yield* ApplicationOverviewView()).actions())
                .disableAccept;
            },
            *click() {
              (yield* ApplicationOverviewView()).submit('ok');
            },
          },
          'Accepter la sélection affichée',
        ),
        button(
          'RejectApplicationSelection',
          {
            type: 'button',
            class: applicationOverview.button,
            disabled: function* () {
              return (yield* (yield* ApplicationOverviewView()).actions())
                .disableReject;
            },
            *click() {
              (yield* ApplicationOverviewView()).submit('rejected');
            },
          },
          'Rejeter la sélection',
        ),
        button(
          'NextApplicationCapture',
          {
            type: 'button',
            class: applicationOverview.button,
            *click() {
              (yield* ApplicationOverviewView()).next();
            },
          },
          'Prochaine capture à examiner',
        ),
      ]),
      div(
        { class: applicationOverview.captures },
        forNode(
          function* () {
            return yield* (yield* ApplicationOverviewView()).applicationOverviewRows();
          },
          { track: (row) => row.subject },
          (row) =>
            div(
              {
                class: applicationOverview.capture,
                'data-testid': 'application-capture',
              },
              [
                strong(function* () {
                  return (yield* row()).title;
                }),
                small(function* () {
                  return (yield* row()).caption;
                }),
                label({ class: applicationOverview.select }, [
                  input('SelectApplicationCapture', {
                    type: 'checkbox',
                    'aria-label': 'Sélectionner cette capture',
                    checked: function* () {
                      return (yield* row()).selected;
                    },
                    disabled: function* () {
                      return (yield* row()).disabled;
                    },
                    *change() {
                      yield* (yield* ApplicationOverviewView()).selected.toggle(
                        (yield* row()).subject,
                      );
                    },
                  }),
                  'Sélectionner cette capture',
                ]),
                p(function* () {
                  return (yield* row()).comparison;
                }),
                div(
                  { class: applicationOverview.imageScroll },
                  img({
                    src: function* () {
                      return safeUrl((yield* row()).image);
                    },
                    alt: function* () {
                      return (yield* row()).alt;
                    },
                    hidden: function* () {
                      return (yield* row()).imageHidden;
                    },
                    class: applicationOverview.image,
                    'data-zoom': function* () {
                      return (yield* row()).zoom;
                    },
                  }),
                ),
                button(
                  'InspectApplicationCapture',
                  {
                    type: 'button',
                    class: applicationOverview.button,
                    disabled: function* () {
                      return (yield* row()).disabled;
                    },
                    *click() {
                      yield* emitOutput(inputs.inspect, (yield* row()).subject);
                    },
                  },
                  'Examiner et donner un verdict',
                ),
              ],
            ),
        ),
      ),
    ]);
  },
).pipe(withProviders((inputs) => [provideApplicationOverviewView(inputs)]));
