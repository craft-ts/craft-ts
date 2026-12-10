/**
 * Upstream `examples/undo-redo-react/src/editorMachine.ts`, as one Craft service.
 *
 * XState keeps `past`, `present` and `future` in the machine context and runs
 * the burst in two states: `idle` and `editing`. Here the burst is a
 * `craftStateMachine` with the same two steps, and the stacks are a `state`
 * whose methods (`type`, `undo`, `redo`) write the three arrays.
 *
 * The quiet timer is a stream: every edit, undo or redo restarts a 700 ms
 * `timer` through `switchMap`, which is what XState's `after` with
 * `reenter: true` does. Re-entering the active step is a no-op in Craft, so the
 * restart cannot be a transition.
 */
import {
  craftComputed,
  craftMethod,
  craftService,
  craftStateMachine,
  initStateMachine,
  insertDeepYieldable,
  insertStatePipe,
  on$,
  source$,
  state,
  transitionStep,
} from '@craft-ts/core';
import { fromSource, merge, switchMap, timer } from '@craft-ts/stream';

/** Maximum number of snapshots kept in the past stack (upstream `HISTORY_LIMIT`). */
export const HISTORY_LIMIT = 20;

/** Milliseconds of typing inactivity before an edit burst is committed (upstream `QUIET_MS`). */
export const QUIET_MS = 700;

export type EditorHistory = Readonly<{
  past: readonly string[];
  present: string;
  future: readonly string[];
}>;

export type HistoryRow = Readonly<{ key: number; text: string }>;

const pushCapped = (
  stack: readonly string[],
  value: string,
): readonly string[] => [...stack, value].slice(-HISTORY_LIMIT);

const shown = (text: string) => text || '∅';

export const { UndoRedoEditor, provideUndoRedoEditor } = craftService(
  { name: 'UndoRedoEditor', providedIn: 'toProvide' },
  function* () {
    // `typeText`, `undo` and `redo` of the upstream machine, as sources the
    // machine reacts to. The payload of `typed` is the new text.
    const typed$ = yield* source$<string, 'typed$'>('typed$');
    const undone$ = yield* source$('undone$');
    const redone$ = yield* source$('redone$');

    // `after: { quiet: … }` with `reenter`: any event restarts the timer, and
    // a timer that has not expired yet is dropped by `switchMap`.
    const quiet$ = merge(
      fromSource(typed$),
      fromSource(undone$),
      fromSource(redone$),
    ).pipe(switchMap(() => timer(QUIET_MS)));

    const burst = yield* craftStateMachine(
      'burst',

      function* () {
        return { typed$, undone$, redone$, quiet$ };
      },

      // Each step declares which events enter it. `idle` is entered on
      // initialisation, after the quiet timer, and after undo or redo (which
      // close the burst). `editing` is entered on a keystroke.
      function* (context, transit) {
        return {
          idle: transitionStep(function* () {
            yield* initStateMachine(() => transit());
            yield* on$(context.quiet$, () => transit());
            yield* on$(context.undone$, () => transit());
            yield* on$(context.redone$, () => transit());
          }),
          editing: transitionStep(function* () {
            yield* on$(context.typed$, () => transit());
          }),
        };
      },

      function* () {
        return { idle: {}, editing: {} };
      },

      function* ({ currentStep }) {
        yield* craftComputed('busy', function* () {
          return (yield* currentStep()) === 'editing';
        });
        yield* craftComputed('statusLabel', function* () {
          return (yield* currentStep()) === 'editing'
            ? 'editing — commits after a pause'
            : 'idle — next keystroke starts a new entry';
        });
      },
    );

    const initialHistory: EditorHistory = { past: [], present: '', future: [] };

    const history = yield* state(
      'history',
      initialHistory,
      insertStatePipe(
        insertDeepYieldable(),
        function* ({ patch, state: current }) {
          // The first keystroke of a burst pushes the value that was there
          // before the burst; the rest of the burst only replaces `present`.
          // The method reads the machine step before the template emits the
          // keystroke, so the step is still the one the burst started from.
          yield* craftMethod('type', function* (value: string) {
            const idle = (yield* burst.currentStep()) === 'idle';
            yield* patch((entry) => ({
              past: idle ? pushCapped(entry.past, entry.present) : entry.past,
              present: value,
              future: [],
            }));
          });

          // Returns whether an entry was undone; the template then emits
          // `undone$`, which closes the burst. Nothing to undo is a no-op.
          yield* craftMethod('undo', function* () {
            const entry = yield* current();
            const previous = entry.past.at(-1);
            if (previous === undefined) return false;
            yield* patch(() => ({
              past: entry.past.slice(0, -1),
              present: previous,
              future: [entry.present, ...entry.future],
            }));
            return true;
          });

          yield* craftMethod('redo', function* () {
            const entry = yield* current();
            const next = entry.future.at(0);
            if (next === undefined) return false;
            yield* patch(() => ({
              past: pushCapped(entry.past, entry.present),
              present: next,
              future: entry.future.slice(1),
            }));
            return true;
          });

          yield* craftComputed('cannotUndo', function* () {
            return (yield* current()).past.length === 0;
          });
          yield* craftComputed('cannotRedo', function* () {
            return (yield* current()).future.length === 0;
          });
          yield* craftComputed('pastTitle', function* () {
            return `past (${(yield* current()).past.length})`;
          });
          yield* craftComputed('futureTitle', function* () {
            return `future (${(yield* current()).future.length})`;
          });
          yield* craftComputed('pastRows', function* () {
            return (yield* current()).past.map(
              (text, key): HistoryRow => ({ key, text: shown(text) }),
            );
          });
          yield* craftComputed('futureRows', function* () {
            return (yield* current()).future.map(
              (text, key): HistoryRow => ({ key, text: shown(text) }),
            );
          });
        },
      ),
    );

    // The template calls these methods, and they are the only place that emits
    // the machine's sources: a source emitted from a method yielded by the
    // service reaches the transitions declared on the same service.
    yield* craftMethod('typeText', function* (value: string) {
      yield* history.type(value);
      typed$.emit(value);
    });

    yield* craftMethod('undoEdit', function* () {
      if (yield* history.undo()) undone$.emit();
    });

    yield* craftMethod('redoEdit', function* () {
      if (yield* history.redo()) redone$.emit();
    });
  },
);
