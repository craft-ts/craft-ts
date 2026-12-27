// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region preview
import {
  craftComponent,
  div,
  img,
  input,
  safeLocalImageUrl,
} from '@craft-ts/component';
import {
  craftComputed,
  craftEffect,
  craftMethod,
  craftService,
  craftUse,
  provideCraftSecurityPolicy,
  state,
  withProviders,
} from '@craft-ts/core';

const previewTypes = ['image/png', 'image/jpeg', 'image/webp'];

const chosenFile = ({ target }: Event) =>
  target instanceof HTMLInputElement ? target.files?.[0] : undefined;

const { PhotoChoice, providePhotoChoice } = craftService(
  { name: 'PhotoChoice', providedIn: 'toProvide' },
  function* () {
    const photo = yield* state(
      'photo',
      undefined as File | undefined,
      function* ({ set, state: current }) {
        yield* craftMethod('choose', (file: File | undefined) => set(file));
        yield* craftComputed('url', function* () {
          const file = yield* current();
          return file && previewTypes.includes(file.type)
            ? URL.createObjectURL(file)
            : undefined;
        });
      },
    );

    // Runs again when the URL changes, and cleans up with the service.
    yield* craftEffect('releaseUrl', function* () {
      return (onCleanup) => {
        const current = craftUse(photo.url());
        onCleanup(() => {
          if (current) URL.revokeObjectURL(current);
        });
      };
    });
  },
);

export const PhotoField = craftComponent('PhotoField', () =>
  div([
    input('photo', {
      type: 'file',
      accept: previewTypes.join(','),
      'aria-label': 'Photo',
      *change(event: Event) {
        yield* PhotoChoice.photo.choose(chosenFile(event));
      },
    }),
    img({
      alt: 'Chosen photo',
      *src() {
        return safeLocalImageUrl(yield* PhotoChoice.photo.url());
      },
    }),
  ]),
).pipe(withProviders(() => [providePhotoChoice()]));

export const providers = [
  provideCraftSecurityPolicy({ dom: { allowLocalImages: true } }),
];
// #endregion preview

describe('guide/app/file-uploads.md #preview', () => {
  let created = 0;
  const createObjectURL = vi.fn(() => `blob:http://localhost/${++created}`);
  const revokeObjectURL = vi.fn();
  const native = {
    createObjectURL: URL.createObjectURL,
    revokeObjectURL: URL.revokeObjectURL,
  };

  beforeEach(() => {
    created = 0;
    vi.clearAllMocks();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  });
  afterEach(() => void Object.assign(URL, native));

  it('shows an accepted photo, refuses an SVG and releases each URL', async () => {
    const view = await renderCraftComponent(PhotoField, { providers });
    const field = view.nativeElement.querySelector('input');
    const src = () =>
      view.nativeElement.querySelector('img')?.getAttribute('src');
    const choose = (type: string) => {
      Object.defineProperty(field, 'files', {
        configurable: true,
        value: [new File(['x'], 'photo', { type })],
      });
      field?.dispatchEvent(new Event('change', { bubbles: true }));
    };

    choose('image/png');
    await vi.waitFor(() => expect(src()).toBe('blob:http://localhost/1'));
    expect(revokeObjectURL).not.toHaveBeenCalled();

    choose('image/webp');
    await vi.waitFor(() => expect(src()).toBe('blob:http://localhost/2'));
    expect(revokeObjectURL).toHaveBeenLastCalledWith('blob:http://localhost/1');

    choose('image/svg+xml');
    await vi.waitFor(() => expect(src()).toBeNull());
    expect(createObjectURL).toHaveBeenCalledTimes(2);

    choose('image/png');
    await vi.waitFor(() => expect(src()).toBe('blob:http://localhost/3'));
    view.destroy();
    expect(revokeObjectURL).toHaveBeenLastCalledWith('blob:http://localhost/3');
  });
});
