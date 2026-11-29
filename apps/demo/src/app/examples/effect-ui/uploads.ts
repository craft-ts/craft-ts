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
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  li,
  p,
  section,
  span,
  ul,
  withComponentProviders,
  type Input,
} from '@craft-ts/component';
import {
  craftComputed,
  craftExpose,
  craftMethod,
  craftService,
  craftSleep,
  on$,
  query,
  state,
  type CraftServiceInput,
} from '@craft-ts/core';
import { badgeUi, buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { provideUploadsEvents, UploadsEvents } from './uploads-events';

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

export const { EffectUploadsView, provideEffectUploadsView } = craftService(
  { name: 'effectUploadsView', providedIn: 'toProvide' },
  function* () {
    const { cancelAll$ } = yield* UploadsEvents();
    yield* craftMethod('cancelAll', function* () {
      cancelAll$.emit();
    });
    const nextUploadId = yield* state('nextUploadId', 0, ({ update }) => ({
      advance: () => update((id) => id + 1),
    }));
    yield* state('uploads', NO_UPLOADS, ({ update }) => ({
      start: function* () {
        const id = yield* nextUploadId();
        yield* nextUploadId.advance();
        const file = FAKE_FILES[id % FAKE_FILES.length];
        yield* update((uploads) => [...uploads, { ...file, id }]);
      },
    }));
  },
);

export const { EffectUploadRowView, provideEffectUploadRowView } =
  craftService(
    { name: 'effectUploadRowView', providedIn: 'toProvide' },
    function* (inputs: {
      readonly $provided: { readonly upload: CraftServiceInput<Upload> };
    }) {
      const upload = yield* inputs.$provided.upload();
      yield* craftExpose('upload', upload);

      // A new attempt is a new param: that is all a restart is.
      const attempt = yield* state('attempt', 0, ({ update }) => ({
        again: () => update((count) => count + 1),
      }));

      yield* query(
        'transfer',
        {
          params: function* () {
            return yield* attempt();
          },
          loader: function* () {
            yield* craftSleep(upload.sizeMegabytes * MILLISECONDS_PER_MEGABYTE, {
              owner: `upload-${upload.id}`,
            });
            return upload.fileName;
          },
        },
        function* ({ cancelLoading, resource }) {
          return {
            cancel: () => cancelLoading(),
            cancelOnCancelAll: on$(UploadsEvents, () => cancelLoading()),
            phase: yield* craftComputed('phase', function* () {
              return yield* resource.matchStatus({
                loading: () => 'Uploading',
                resolved: () => 'Done',
                idle: () => 'Cancelled',
                otherwise: () => 'Uploading',
              });
            }),
            isUploading: yield* craftComputed('isUploading', function* () {
              return yield* resource.matchStatus({
                loading: () => true,
                otherwise: () => false,
              });
            }),
            isCancelled: yield* craftComputed('isCancelled', function* () {
              return yield* resource.matchStatus({
                loading: () => false,
                idle: () => true,
                otherwise: () => false,
              });
            }),
          };
        },
      );
    },
  );

const UploadRow = craftComponent(
  'UploadRow',
  {},
  (_inputs: { readonly upload: Input<Upload> }) =>
    li({ class: example.item }, [
      div({ class: example.row }, [
        span({ class: example.itemTitle }, function* () {
          return (yield* EffectUploadRowView()).upload.fileName;
        }),
        span({ class: example.hint }, function* () {
          return `${(yield* EffectUploadRowView()).upload.sizeMegabytes} MB`;
        }),
        span(
          { class: badgeUi.root, 'data-tone': 'info' },
          EffectUploadRowView.transfer.phase,
        ),
        ifNode(
          'uploadCancellable',
          EffectUploadRowView.transfer.isUploading,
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
                click: EffectUploadRowView.attempt.again,
              },
              'Restart',
            ),
        ),
      ]),
    ]),
).pipe(
  withComponentProviders(({ upload }) => [
    provideEffectUploadRowView({ upload }),
  ]),
);

const EffectUploads = craftComponent(
  'EffectUploads',
  { providers: [provideEffectUploadsView(), provideUploadsEvents()] },
  () =>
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
            click: EffectUploadsView.cancelAll,
          },
          'Cancel all',
        ),
      ]),
      ul(
        { class: example.list },
        forNode(
          EffectUploadsView.uploads,
          { track: (upload) => upload.id },
          (upload) => UploadRow({ upload }),
        ),
      ),
    ]),
);

export default EffectUploads;
