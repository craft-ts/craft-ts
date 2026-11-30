/**
 * Effect UI "File Preview": read a text file, with a Cancel while it reads.
 *
 * Effect UI models the page as a tagged union (NoFile, Reading, Read,
 * Cancelled, Failed), runs a `ReadFile` Command in `switch` mode and sends
 * `Command.interrupt(ReadFile)` to cancel it. Craft derives the same five
 * phases from one `query`: its loading state and the shape of its result.
 * Cancelling is another call with no file, since a new call replaces the run
 * in flight. (`cancelLoading()` of an `asyncProcess` does not stop the work.)
 * The file is read by awaiting the browser's promise through `craftAwait`, so
 * a rejection stays a typed exception.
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
  catchTag,
  CRAFT_PROMISE_REJECTED_CODE,
  craftAwait,
  craftComputed,
  craftService,
  query,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { eventFile } from './event-file';

const HEAD_LINES = 10;

// One object shape for every outcome: a union of result shapes defeats the
// loader's inference. An empty `name` means "no file".
type Read = {
  readonly name: string;
  readonly cancelled: boolean;
  readonly readable: boolean;
  readonly lines: number;
  readonly head: string;
};

function toRead(
  name: string,
  text: string | undefined,
  cancelled = false,
): Read {
  const lines = (text ?? '').split('\n');
  return {
    name,
    cancelled,
    readable: text !== undefined,
    lines: lines.length,
    head: lines.slice(0, HEAD_LINES).join('\n'),
  };
}

type Phase =
  | { readonly phase: 'NoFile' }
  | { readonly phase: 'Reading' }
  | {
      readonly phase: 'Read';
      readonly name: string;
      readonly lines: number;
      readonly head: string;
    }
  | { readonly phase: 'Cancelled' }
  | { readonly phase: 'Failed'; readonly name: string };

export const { EffectFilePreviewView, provideEffectFilePreviewView } =
  craftService(
    { name: 'effectFilePreviewView', providedIn: 'toProvide' },
    function* () {
      // The query is the whole model. A new call replaces the run in flight,
      // so cancelling is just a call with no file: no flag, no second write.
      yield* query(
        'preview',
        {
          method: (event: Event) => ({
            file: eventFile(event),
            cancelled: event.type === 'click',
          }),
          loader: function* ({ params: { file, cancelled } }) {
            if (file === undefined) return toRead('', undefined, cancelled);
            // A rejected read is recovered here, so the route never has to
            // handle it: the file is just reported as unreadable.
            const text = yield* craftAwait(() => file.text()).pipe(
              catchTag(CRAFT_PROMISE_REJECTED_CODE, function* () {
                return undefined;
              }),
            );
            return toRead(file.name, text);
          },
        },
        function* ({ resource }) {
          return {
            phase: yield* craftComputed('phase', function* () {
              if (yield* resource.isLoading()) return { phase: 'Reading' } satisfies Phase;
              const read = yield* resource.value();
              if (read === undefined || (read.name === '' && !read.cancelled)) {
                return { phase: 'NoFile' } satisfies Phase;
              }
              if (read.cancelled) return { phase: 'Cancelled' } satisfies Phase;
              return read.readable
                ? ({ phase: 'Read', ...read } satisfies Phase)
                : ({ phase: 'Failed', name: read.name } satisfies Phase);
            }),
          };
        },
      );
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
          change: EffectFilePreviewView.preview.call,
        }),
      ]),
      matchNode.exhaustive(EffectFilePreviewView.preview.phase, 'phase', {
        NoFile: () =>
          p(
            { class: example.hint },
            'Choose a text file to preview it.',
          ),
        Reading: () =>
          div({ class: example.row }, [
            p('Reading…'),
            button(
              'cancel-reading',
              {
                type: 'button',
                class: buttonUi.root,
                'data-variant': 'secondary',
                click: EffectFilePreviewView.preview.call,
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
        Cancelled: () =>
          p({ class: example.hint }, 'Cancelled reading.'),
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
