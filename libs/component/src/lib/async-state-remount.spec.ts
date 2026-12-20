// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  craftComputed,
  craftService,
  query,
  withProviders,
} from '@craft-ts/core';
import {
  asyncStateNode,
  craftComponent,
  div,
  p,
  pendingNode,
  span,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

/**
 * A service gives the template the same shortcut object every time it is
 * provided: `Rows.query` is one object, shared by every mount of every
 * component that reads it. What the node answers belongs to ONE mount, to the
 * injector that built its query.
 *
 * The notice of a resource was cached under the shortcut alone, so the second
 * mount was handed the notice of the first, built on an injector that had
 * since been destroyed: nothing the second mount suspended on was recognised
 * as answered, and its page failed with `CraftUnhandledPendingError`. In SSR
 * the shortcut is shared by every request.
 */

/** A loader that answers only when the test lets it, mount after mount. */
function gatedLoader() {
  const waiting: Array<(rows: { readonly text: string }) => void> = [];
  return {
    loader: () =>
      new Promise<{ readonly text: string }>((resolve) => {
        waiting.push(resolve);
      }),
    release: (text: string) => waiting.shift()?.({ text }),
  };
}

let pages = 0;

function rowsPage() {
  pages += 1;
  const gate = gatedLoader();
  const { Rows, provideRows } = craftService(
    { name: 'rows', providedIn: 'toProvide' },
    function* () {
      yield* query(
        'rows',
        { params: () => true as const, loader: gate.loader },
        function* ({ settledState }) {
          yield* craftComputed('label', function* () {
            return (yield* settledState()).text;
          });
        },
      );
    },
  );
  const page = craftComponent(`RemountRowsPage${pages}`, () =>
    div([
      // The shortcut, read from outside any injector: the same object on
      // every mount.
      slotted(asyncStateNode(Rows.rows, { loading: () => p('loading') })),
      div([span(Rows.rows.label)]).pipe(pendingNode()),
    ]),
  ).pipe(withProviders(() => [provideRows()]));
  return { page, gate };
}

describe('asyncStateNode on a resource read through a service shortcut', () => {
  it('answers the loading state of a second mount, not the first one it replaces', async () => {
    const { page, gate } = rowsPage();

    const first = await renderCraftComponent(page);
    expect(first.nativeElement.textContent).toBe('loading');
    gate.release('first');
    await first.flush();
    expect(first.nativeElement.textContent).toBe('first');
    first.destroy();

    // Same component, same shortcut, a new injector: the query starts over.
    const second = await renderCraftComponent(page);
    try {
      expect(second.nativeElement.textContent).toBe('loading');
      gate.release('second');
      await second.flush();
      expect(second.nativeElement.textContent).toBe('second');
    } finally {
      second.destroy();
    }
  });

  it('keeps two mounts alive at once apart', async () => {
    const { page, gate } = rowsPage();

    const a = await renderCraftComponent(page);
    const b = await renderCraftComponent(page);
    try {
      expect(a.nativeElement.textContent).toBe('loading');
      expect(b.nativeElement.textContent).toBe('loading');
      // Each mount has its own query: the first load to finish is the first
      // mount's, and the second is still waiting.
      gate.release('a');
      await a.flush();
      await b.flush();
      expect(a.nativeElement.textContent).toBe('a');
      expect(b.nativeElement.textContent).toBe('loading');
      gate.release('b');
      await b.flush();
      expect(b.nativeElement.textContent).toBe('b');
    } finally {
      a.destroy();
      b.destroy();
    }
  });
});
