/**
 * Effect UI "File Preview": read a text file, with a Cancel while it reads.
 *
 * Effect UI models the page as a tagged union (NoFile, Reading, Read,
 * Cancelled, Failed), runs a `ReadFile` Command in `switch` mode and sends
 * `Command.interrupt(ReadFile)` to cancel it. Craft derives the same five
 * phases from what is already there: the status of the `asyncProcess` that reads the
 * file, and one flag for the cancel the user asked for. Nothing mirrors the
 * query's progress, and the file is read by awaiting the browser's promise
 * through `craftAwait`, so a rejection stays a typed exception.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/file-preview
 */
import {
  button,
  craftComponent,
  div,
  heading,
  input,
  label,
  matchNode,
  p,
  pre,
  section,
} from '@craft-ts/component';
import {
  asyncProcess,
  catchTag,
  CRAFT_PROMISE_REJECTED_CODE,
  craftAwait,
  craftComputed,
  craftMethod,
  craftService,
  state,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { eventFile } from './event-file';

const HEAD_LINES = 10;

// One object shape, not a union: a union of result shapes defeats the loader's
// inference.
type ReadResult = {
  readonly readable: boolean;
  readonly lines: number;
  readonly head: string;
};

function toReadResult(text: string | undefined): ReadResult {
  if (text === undefined) return { readable: false, lines: 0, head: '' };
  const lines = text.split('\n');
  return {
    readable: true,
    lines: lines.length,
    head: lines.slice(0, HEAD_LINES).join('\n'),
  };
}

type Phase =
  | { readonly phase: 'NoFile' }
  | { readonly phase: 'Reading'; readonly name: string }
  | {
      readonly phase: 'Read';
      readonly name: string;
      readonly lines: number;
      readonly head: string;
    }
  | { readonly phase: 'Cancelled'; readonly name: string }
  | { readonly phase: 'Failed'; readonly name: string };

// One constructor per phase, so the union is built and never widened.
const phaseOf = {
  noFile: (): Phase => ({ phase: 'NoFile' }),
  reading: (name: string): Phase => ({ phase: 'Reading', name }),
  read: (name: string, lines: number, head: string): Phase => ({
    phase: 'Read',
    name,
    lines,
    head,
  }),
  cancelled: (name: string): Phase => ({ phase: 'Cancelled', name }),
  failed: (name: string): Phase => ({ phase: 'Failed', name }),
};

export const { EffectFilePreviewView, provideEffectFilePreviewView } =
  craftService(
    { name: 'effectFilePreviewView', providedIn: 'toProvide' },
    function* () {
      const chosenName = yield* state('chosenName', '', ({ set }) => ({
        choose: (name: string) => set(name),
      }));
      const wasCancelled = yield* state('wasCancelled', false, ({ set }) => ({
        forget: () => set(false),
        markCancelled: () => set(true),
      }));

      const preview = yield* asyncProcess(
        'preview',
        {
          method: (file: File) => ({ file }),
          loader: function* ({ params: { file } }) {
            // A rejected read is recovered here, so the route never has to
            // handle it: the file is just reported as unreadable.
            const text = yield* craftAwait(() => file.text()).pipe(
              catchTag(CRAFT_PROMISE_REJECTED_CODE, function* () {
                return undefined;
              }),
            );
            return toReadResult(text);
          },
        },
        ({ cancelLoading }) => ({ cancel: () => cancelLoading() }),
      );

      yield* craftMethod('chooseFile', function* (event: Event) {
        const file = eventFile(event);
        if (file === undefined) return;
        yield* chosenName.choose(file.name);
        yield* wasCancelled.forget();
        yield* preview.method(file);
      });
      yield* craftMethod('cancelReading', function* () {
        yield* preview.cancel();
        yield* wasCancelled.markCancelled();
      });

      yield* craftComputed('phase', function* () {
        const name = yield* chosenName();
        const settledPhase = function* () {
          return (yield* wasCancelled())
            ? phaseOf.cancelled(name)
            : phaseOf.noFile();
        };
        return yield* preview.matchStatus({
          loading: () => phaseOf.reading(name),
          resolved: function* () {
            const read = yield* preview.value();
            if (read === undefined) return yield* settledPhase();
            return read.readable
              ? phaseOf.read(name, read.lines, read.head)
              : phaseOf.failed(name);
          },
          otherwise: settledPhase,
        });
      });
    },
  );

const EffectFilePreview = craftComponent(
  'EffectFilePreview',
  { providers: [provideEffectFilePreviewView()] },
  () =>
    section({ class: example.page, 'data-testid': 'effect-file-preview' }, [
      heading({ class: example.title }, 'File preview'),
      label({ class: example.label }, [
        'Choose a file',
        input('choose-file', {
          type: 'file',
          class: example.input,
          change: EffectFilePreviewView.chooseFile,
        }),
      ]),
      matchNode.exhaustive(EffectFilePreviewView.phase, 'phase', {
        NoFile: () =>
          p(
            { class: example.hint },
            'Choose a text file to preview it.',
          ),
        Reading: (reading) =>
          div({ class: example.row }, [
            p(['Reading ', reading.name, '…']),
            button(
              'cancel-reading',
              {
                type: 'button',
                class: buttonUi.root,
                'data-variant': 'secondary',
                click: EffectFilePreviewView.cancelReading,
              },
              'Cancel',
            ),
          ]),
        Read: (read) =>
          div({ class: example.result }, [
            heading({ class: example.subtitle }, [
              read.name,
              ': ',
              read.lines,
              ' lines',
            ]),
            pre({ class: example.code }, read.head),
          ]),
        Cancelled: (cancelled) =>
          p({ class: example.hint }, ['Cancelled reading ', cancelled.name, '.']),
        Failed: (failed) =>
          p({ class: example.error, role: 'alert' }, [
            "Couldn't read ",
            failed.name,
            '.',
          ]),
      }),
    ]),
);

export default EffectFilePreview;
