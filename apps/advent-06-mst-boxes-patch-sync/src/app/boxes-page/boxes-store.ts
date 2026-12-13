/**
 * Upstream `stores/domain-state.js` and `stores/socket.js`, as one service.
 *
 * MST's recommended sync is three lines: `onPatch(store, socketSend)`,
 * `socket.onmessage = applyPatch`, and an `isHandlingMessage` flag so that a
 * patch received from the socket is not sent back to it.
 *
 * Here a local action does not write the canvas: it emits the patches it
 * produces (`localPatches$`), computed as the difference between the canvas
 * before and after it. The wire sends those and yields what the other clients
 * sent. The canvas applies both streams with the same function, but only the
 * local one is linked to the wire: a received patch never enters
 * `localPatches$`, so there is no echo to suppress and no flag to keep.
 */
import {
  craftComputed,
  craftMethod,
  CraftRandomRuntime,
  craftService,
  insertStatePipe,
  on$,
  source$,
  state,
  type CraftPointerGesture,
} from '@craft-ts/core';
import { filter, share } from '@craft-ts/stream';
import { diffJson } from '../json-patch';
import { PatchTransport, type PatchBatch } from '../patch-transport';
import {
  applyCanvasPatches,
  arrowViews,
  boxViews,
  createBox,
  EMPTY_JOURNAL,
  GENERATED_COUNT,
  generateStuff,
  INITIAL_CANVAS,
  journalSummary,
  placeBox,
  record,
  renameBox,
  selectBox,
  selectedBox,
  type Canvas,
} from './canvas';
import type { CanvasClick } from './dom-events';

/** Where the grabbed box was when the pointer went down. */
type Grab = { readonly id: string; readonly x: number; readonly y: number };

const noGrab = (): Grab | null => null;

/** An action as MST reports it: the patches between before and after. */
const patchesOf = (current: Canvas, change: (canvas: Canvas) => Canvas) =>
  diffJson(current, change(current));

export const { BoxesStore, provideBoxesStore } = craftService(
  { name: 'BoxesStore', providedIn: 'toProvide' },
  function* () {
    // Only local actions emit here. A generic canvas-change stream would also
    // include remote writes and send them back to the peers.
    const localPatches$ = yield* source$<PatchBatch, 'localPatches$'>(
      'localPatches$',
    );
    // An action that changed nothing (selecting the selected box) sends nothing.
    const changes$ = localPatches$.pipe(filter((batch) => batch.length > 0));
    // `onPatch(store, socketSend)` + `socket.onmessage`, as one shared link.
    const received$ = (yield* PatchTransport()).link(changes$).pipe(share());

    // Upstream `Store`. Local and remote patches take the same path in.
    const canvas = yield* state(
      'canvas',
      INITIAL_CANVAS,
      insertStatePipe(
        function* ({ update }) {
          yield* on$(changes$, (patches) =>
            update((current) => applyCanvasPatches(current, patches)),
          );
          // `socket.onmessage = (event) => applyPatch(store, data)`
          yield* on$(received$, (patches) =>
            update((current) => applyCanvasPatches(current, patches)),
          );
        },
        function* ({ state: current }) {
          yield* craftComputed('boxes', function* () {
            return boxViews(yield* current());
          });
          yield* craftComputed('arrows', function* () {
            return arrowViews(yield* current());
          });
          // Upstream `Sidebar`: open with the caption of the selected box.
          yield* craftComputed('hasSelection', function* () {
            return selectedBox(yield* current()) !== undefined;
          });
          yield* craftComputed('caption', function* () {
            return selectedBox(yield* current())?.name ?? '';
          });
        },
      ),
    );

    // Upstream `server.js` logs every message; the page shows both directions.
    yield* state(
      'journal',
      EMPTY_JOURNAL,
      insertStatePipe(
        function* ({ update }) {
          yield* on$(changes$, (patches) =>
            update((journal) => record(journal, 'sent', patches)),
          );
          yield* on$(received$, (patches) =>
            update((journal) => record(journal, 'received', patches)),
          );
        },
        function* ({ state: journal }) {
          yield* craftComputed('summary', function* () {
            return journalSummary(yield* journal());
          });
          yield* craftComputed('entries', function* () {
            return (yield* journal()).entries;
          });
        },
      ),
    );

    // The box being dragged, local to this tab: it is not part of the canvas.
    const grab = yield* state('grab', noGrab(), function* ({ set }) {
      yield* craftMethod('take', function* (id: string) {
        const box = (yield* canvas()).boxes[id];
        yield* set(box ? { id, x: box.x, y: box.y } : null);
      });
    });

    // `BoxView.handleClick`: `store.setSelection(box.id)`.
    yield* craftMethod('select', function* (id: string) {
      localPatches$.emit(
        patchesOf(yield* canvas(), (current) => selectBox(current, id)),
      );
    });

    // `BoxView.handleDrag` → `box.move(dx, dy)`, on every pointer move.
    yield* craftMethod('dragTo', function* (gesture: CraftPointerGesture) {
      const grabbed = yield* grab();
      if (!grabbed) return;
      const x = grabbed.x + gesture.deltaX;
      const y = grabbed.y + gesture.deltaY;
      localPatches$.emit(
        patchesOf(yield* canvas(), (current) =>
          placeBox(current, grabbed.id, x, y),
        ),
      );
    });

    // `Sidebar.onChange` → `selection.setName(value)`.
    yield* craftMethod('rename', function* (name: string) {
      localPatches$.emit(
        patchesOf(yield* canvas(), (current) =>
          current.selection === null
            ? current
            : renameBox(current, current.selection, name),
        ),
      );
    });

    // `Canvas.onCanvasClick`: Ctrl + click is
    // `store.createBox("Hi.", x, y, store.selection)`, a plain click deselects.
    yield* craftMethod('clickCanvas', function* (click: CanvasClick) {
      if (click.kind !== 'create') {
        localPatches$.emit(
          patchesOf(yield* canvas(), (current) => selectBox(current, null)),
        );
        return;
      }
      const id = yield* CraftRandomRuntime.uuid();
      const arrowId = yield* CraftRandomRuntime.uuid();
      localPatches$.emit(
        patchesOf(yield* canvas(), (current) =>
          createBox(current, {
            id,
            arrowId,
            name: 'Hi.',
            x: click.x,
            y: click.y,
          }),
        ),
      );
    });

    // The `!` button: `generateStuff(20)` in one `runInAction`.
    yield* craftMethod('generate', function* () {
      const random = yield* CraftRandomRuntime();
      localPatches$.emit(
        patchesOf(yield* canvas(), (current) =>
          generateStuff(current, GENERATED_COUNT, random),
        ),
      );
    });
  },
);
