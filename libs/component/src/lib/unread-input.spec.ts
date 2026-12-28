// @vitest-environment jsdom
import {
  craftMethod,
  craftService,
  type CraftServiceInput,
  withProviders,
} from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, craftComponent, div, type Input } from '../index';
import { renderCraftComponent } from './testing';

const warnings = () =>
  vi
    .mocked(console.warn)
    .mock.calls.map(([message]) => String(message))
    .filter((message) => message.includes('was not read while it rendered'));

describe('an input that is not read while the component renders', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('is not reported when a service that was handed the inputs reads it later', async () => {
    const picked = vi.fn();
    const { RowView, provideRowView } = craftService(
      { name: 'RowView', providedIn: 'toProvide' },
      function* (inputs: { $provided: { rowId: CraftServiceInput<string> } }) {
        yield* craftMethod('pick', function* () {
          picked(yield* inputs.$provided.rowId());
        });
      },
    );
    const Row = craftComponent(
      'ReadLaterRow',
      (_inputs: { readonly rowId: Input<string> }) =>
        button('pick', { type: 'button', click: RowView.pick }, 'Pick'),
    ).pipe(withProviders((inputs) => [provideRowView(inputs)]));
    const App = craftComponent('ReadLaterApp', () =>
      div([Row({ rowId: 'row-1' })]),
    );

    const { nativeElement } = await renderCraftComponent(App, {});
    nativeElement.querySelector('button')?.click();

    await vi.waitFor(() => expect(picked).toHaveBeenCalledWith('row-1'));
    expect(warnings()).toEqual([]);
  });

  it('is not reported when a service called with the inputs reads it later', async () => {
    const { CalledView } = craftService(
      { name: 'CalledView', providedIn: 'function' },
      function* (inputs: { rowId: CraftServiceInput<string> }) {
        yield* craftMethod('pick', function* () {
          return yield* inputs.rowId();
        });
      },
    );
    const Row = craftComponent(
      'CalledRow',
      function* (inputs: { readonly rowId: Input<string> }) {
        const view = yield* CalledView(inputs);
        return button('pick', { type: 'button', click: view.pick }, 'Pick');
      },
    );
    const App = craftComponent('CalledApp', () =>
      div([Row({ rowId: 'row-1' })]),
    );

    await renderCraftComponent(App, {});

    expect(warnings()).toEqual([]);
  });

  it('is reported when neither the template nor that service mentions it', async () => {
    const { NoteView, provideNoteView } = craftService(
      { name: 'NoteView', providedIn: 'toProvide' },
      function* (inputs: {
        $provided: {
          rowId: CraftServiceInput<string>;
          forgotten: CraftServiceInput<string>;
        };
      }) {
        yield* craftMethod('pick', function* () {
          return yield* inputs.$provided.rowId();
        });
      },
    );
    const Note = craftComponent(
      'ForgottenNote',
      (_inputs: {
        readonly rowId: Input<string>;
        readonly forgotten: Input<string>;
      }) => button('pick', { type: 'button', click: NoteView.pick }, 'Pick'),
    ).pipe(withProviders((inputs) => [provideNoteView(inputs)]));
    const App = craftComponent('ForgottenApp', () =>
      div([Note({ rowId: 'row-1', forgotten: 'lost' })]),
    );

    await renderCraftComponent(App, {});

    expect(warnings()).toEqual([
      expect.stringContaining('"forgotten" passed to ForgottenNote'),
    ]);
  });

  it('is reported when only a service that never got the inputs mentions it', async () => {
    const { OtherView, provideOtherView } = craftService(
      { name: 'OtherView', providedIn: 'toProvide' },
      function* () {
        yield* craftMethod('pick', () => ({ rowId: 'row-1' }).rowId);
      },
    );
    const Lone = craftComponent(
      'LoneRow',
      (_inputs: { readonly rowId: Input<string> }) =>
        button('pick', { type: 'button', click: OtherView.pick }, 'Pick'),
    ).pipe(withProviders(() => [provideOtherView()]));
    const App = craftComponent('LoneApp', () => div([Lone({ rowId: 'r' })]));

    await renderCraftComponent(App, {});

    expect(warnings()).toHaveLength(1);
  });
});
