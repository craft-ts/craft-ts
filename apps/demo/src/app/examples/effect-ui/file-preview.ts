/**
 * Effect UI "File Preview": read a text file, with a Cancel while it reads.
 *
 * Effect UI models the page as a tagged union (NoFile, Reading, Read,
 * Cancelled, Failed), runs a `ReadFile` Command in `switch` mode and sends
 * `Command.interrupt(ReadFile)` to cancel it. In Craft the chosen file is the
 * only state, and the preview is an `asyncProcess` whose params are that file
 * (a browser read, not a server one): choosing a file starts the read,
 * choosing another drops it, and Cancel is the process's own `cancelLoading`.
 * The five phases are derived from the file and the process, so
 * nothing records that a cancel happened: a read result that belongs to
 * another file is what "cancelled" looks like.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/file-preview
 */
import {
  button,
  craftComponent, withProviders,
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
  craftService,
  state,
  craftMethod,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { eventFile } from './event-file';

const HEAD_LINES = 10;

// One object shape, not a union: a union of result shapes defeats the loader's
// inference. The result names the file it was read from.
type ReadResult = {
  readonly file: File;
  readonly readable: boolean;
  readonly lines: number;
  readonly head: string;
};

function toReadResult(file: File, text: string | undefined): ReadResult {
  if (text === undefined) return { file, readable: false, lines: 0, head: '' };
  const lines = text.split('\n');
  return {
    file,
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

const noFile = (): File | undefined => undefined;

export const { EffectFilePreviewView, provideEffectFilePreviewView } =
  craftService(
    { name: 'effectFilePreviewView', providedIn: 'toProvide' },
    function* () {
      const file = yield* state('file', noFile(), function* ({ set }) {
        yield* craftMethod('choose', (event: Event) => set(eventFile(event)));
      });

      const preview = yield* asyncProcess(
        'preview',
        {
          // No file, no read: the process stays idle until one is chosen.
          params: file,
          loader: function* ({ params }) {
            // A rejected read is recovered here, so the route never has to
            // handle it: the file is just reported as unreadable.
            const text = yield* craftAwait(() => params.text()).pipe(
              catchTag(CRAFT_PROMISE_REJECTED_CODE, function* () {
                return undefined;
              }),
            );
            return toReadResult(params, text);
          },
        },
        function* ({ cancelLoading }) {
          yield* craftMethod('cancel', () => cancelLoading());
        },
      );

      yield* craftComputed('phase', function* (): Generator<
        unknown,
        Phase
      > {
        const chosen = yield* file();
        if (chosen === undefined) return { phase: 'NoFile' };
        const { name } = chosen;
        if (yield* preview.isLoading()) return { phase: 'Reading', name };
        const read = yield* preview.value();
        if (read?.file !== chosen) return { phase: 'Cancelled', name };
        return read.readable
          ? { phase: 'Read', name, lines: read.lines, head: read.head }
          : { phase: 'Failed', name };
      });
    },
  );

const EffectFilePreview = craftComponent(
  'EffectFilePreview',
  () =>
    section({ class: example.page, 'data-testid': 'effect-file-preview' }, [
      heading({ class: example.title }, 'File preview'),
      label({ class: example.label }, [
        'Choose a file',
        input('choose-file', {
          type: 'file',
          class: example.input,
          change: EffectFilePreviewView.file.choose,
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
            button('cancel-reading',
              {
                type: 'button',
                class: buttonUi.root,
                'data-variant': 'secondary',
                click: EffectFilePreviewView.preview.cancel,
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
).pipe(withProviders([provideEffectFilePreviewView()]));

export default EffectFilePreview;
