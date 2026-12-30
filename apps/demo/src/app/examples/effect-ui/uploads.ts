/**
 * Effect UI "Interrupting Commands": uploads you can cancel and restart.
 *
 * Effect UI keys a Command by `uploadId` and runs it in `switch` mode, so
 * `Command.interrupt(UploadFile, { uploadId })` stops one upload and
 * `Command.interrupt(UploadFile)` stops them all. Craft has no Command to
 * interrupt: each upload row owns a `query`, and the query already knows how
 * to abort its own load. The status shown on the row is read from the query,
 * not mirrored in a model.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/interrupting-commands
 */
import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  li,
  noFeedback,
  p,
  section,
  span,
  type Input,
  ul,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  craftService,
  craftSleep,
  on$,
  query,
  state,
  type CraftServiceInput,
  craftMethod,
  deepYieldable,
} from '@craft-ts/core';
import { badgeUi, buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import {
  provideEffectUploadsEvents,
  EffectUploadsEvents,
} from './uploads-events';

type Upload = {
  readonly id: number;
  readonly fileName: string;
  readonly sizeMegabytes: number;
};

const FAKE_FILES: readonly Omit<Upload, 'id'>[] = [
  { fileName: 'vacation-photos.zip', sizeMegabytes: 48 },
  { fileName: 'demo-recording.mp4', sizeMegabytes: 87 },
  { fileName: 'quarterly-report.pdf', sizeMegabytes: 12 },
  { fileName: 'design-assets.sketch', sizeMegabytes: 34 },
  { fileName: 'database-backup.sql', sizeMegabytes: 61 },
];

const MILLISECONDS_PER_MEGABYTE = 100;
const NO_UPLOADS: readonly Upload[] = [];

/** The list only grows, so its length is the next id. */
const nextUpload = (uploads: readonly Upload[]): Upload => ({
  ...FAKE_FILES[uploads.length % FAKE_FILES.length],
  id: uploads.length,
});

export const { EffectUploadsView, provideEffectUploadsView } = craftService(
  { name: 'effectUploadsView', providedIn: 'toProvide' },
  function* () {
    yield* state('uploads', NO_UPLOADS, function* ({ update }) {
      yield* craftMethod('start', () =>
        update((uploads) => [...uploads, nextUpload(uploads)]),
      );
    });
  },
);

// The row's whole model is one query: cancelling is the query's
// `cancelLoading`, restarting is its `reload`, and the phase is its status.
export const { EffectUploadRowView, provideEffectUploadRowView } = craftService(
  { name: 'effectUploadRowView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: { readonly upload: CraftServiceInput<Upload> };
  }) {
    yield* craftComputed('sizeLabel', function* () {
      return `${(yield* inputs.$provided.upload()).sizeMegabytes} MB`;
    });
    yield* query(
      'transfer',
      {
        params: inputs.$provided.upload,
        loader: function* ({ params }) {
          yield* craftSleep(params.sizeMegabytes * MILLISECONDS_PER_MEGABYTE, {
            owner: `upload-${params.id}`,
          });
          return params.fileName;
        },
      },
      function* ({ cancelLoading, reload, resource }) {
        yield* craftMethod('cancel', () => cancelLoading());
        yield* craftMethod('restart', () => reload());
        yield* on$(EffectUploadsEvents, () => cancelLoading());
        yield* craftComputed('phase', function* () {
          const status = yield* resource.status();
          if (status === 'resolved') return 'Done';
          return status === 'idle' ? 'Cancelled' : 'Uploading';
        });
        yield* craftComputed('isCancelled', function* () {
          return (yield* resource.status()) === 'idle';
        });
      },
    );
  },
);

const EffectUploadRow = craftComponent(
  'EffectUploadRow',
  (inputs: { readonly upload: Input<Upload> }) =>
    li({ class: example.item }, [
      asyncStateNode(EffectUploadRowView.transfer, {
        busy: noFeedback(
          'The phase badge and the cancel button follow the status.',
        ),
      }),
      div({ class: example.row }, [
        span(
          { class: example.itemTitle },
          deepYieldable(inputs.upload).fileName,
        ),
        span({ class: example.hint }, EffectUploadRowView.sizeLabel),
        span(
          { class: badgeUi.root, 'data-tone': 'info' },
          EffectUploadRowView.transfer.phase,
        ),
        ifNode(
          'uploadCancellable',
          EffectUploadRowView.transfer.isLoading,
          () =>
            button(
              'cancel-upload',
              {
                type: 'button',
                class: buttonUi.root,
                'data-variant': 'secondary',
                click: EffectUploadRowView.transfer.cancel,
              },
              'Cancel',
            ),
        ),
        ifNode(
          'uploadRestartable',
          EffectUploadRowView.transfer.isCancelled,
          () =>
            button(
              'restart-upload',
              {
                type: 'button',
                class: buttonUi.root,
                'data-variant': 'secondary',
                click: EffectUploadRowView.transfer.restart,
              },
              'Restart',
            ),
        ),
      ]),
    ]),
).pipe(withProviders(({ upload }) => [provideEffectUploadRowView({ upload })]));

const EffectUploads = craftComponent('EffectUploads', () =>
  section({ class: example.page, 'data-testid': 'effect-uploads' }, [
    heading({ class: example.title }, 'File uploads'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'Each upload owns its transfer. Cancel one, cancel all, or restart a cancelled one: the others keep going.',
    ),
    div({ class: example.row }, [
      button(
        'start-upload',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'primary',
          click: EffectUploadsView.uploads.start,
        },
        'Upload a file',
      ),
      button(
        'cancel-all',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          click: EffectUploadsEvents.cancelAll$.emit,
        },
        'Cancel all',
      ),
    ]),
    ul(
      { class: example.list },
      forNode(
        EffectUploadsView.uploads,
        { track: (upload) => upload.id },
        (upload) => EffectUploadRow({ upload }),
      ),
    ),
  ]),
).pipe(
  withProviders(() => [
    provideEffectUploadsView(),
    provideEffectUploadsEvents(),
  ]),
);

export default EffectUploads;
