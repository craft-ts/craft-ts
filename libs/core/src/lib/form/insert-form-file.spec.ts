// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { CraftTestBed } from '../host/craft-test-bed';
import { craftUse } from '../craft-use';
import { mutation } from '../mutation';
import { state } from '../state';
import { insertForm } from './insert-form';
import { insertFormSubmit } from './insert-form-submit';

type AnimalDraft = { name: string; photo: File | undefined };

describe('insertForm: a File value', () => {
  it('reaches the mutation as the same object, never serialized', async () => {
    const stringified = vi.spyOn(JSON, 'stringify');
    await CraftTestBed.runInCraftContext(async () => {
      const received: unknown[] = [];
      const save = craftUse(
        mutation('save', {
          method: (draft: AnimalDraft) => draft,
          loader: async ({ params }) => {
            received.push(params.photo);
            return params.name;
          },
        }),
      );
      const animalForm = craftUse(
        state(
          'animalForm',
          { name: 'Ada', photo: undefined } as AnimalDraft,
          insertForm(insertFormSubmit(save)),
        ),
      );
      const photo = new File(['abc'], 'cat.png', { type: 'image/png' });

      animalForm.form.photo.set(photo);
      expect(craftUse(animalForm.form.photo.value())).toBe(photo);
      animalForm.form.submit();
      await vi.waitFor(() => expect(received).toHaveLength(1));

      expect(received[0]).toBe(photo);
    });
    // Neither the File nor a value holding it went through JSON.
    const serialized = stringified.mock.calls.filter(([value]) => {
      const record = value as { photo?: unknown } | null | undefined;
      return value instanceof Blob || record?.photo instanceof Blob;
    });
    expect(serialized).toEqual([]);
    stringified.mockRestore();
  });
});
