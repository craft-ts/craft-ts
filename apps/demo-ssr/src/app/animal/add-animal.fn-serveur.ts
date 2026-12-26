import { craftException, type StandardSchemaV1 } from '@craft-ts/core';
import { fileField, serverFunction } from '@craft-ts/core/server';
import { imageExtension } from '../upload/image-signature';

type Input = { readonly name: string };

const inputSchema: StandardSchemaV1<Input, Input> = {
  '~standard': {
    version: 1,
    vendor: 'demo-ssr',
    types: undefined,
    validate: (value) => {
      const name =
        typeof value === 'object' &&
        value !== null &&
        'name' in value &&
        typeof value.name === 'string'
          ? value.name.trim()
          : '';
      return name.length >= 2 && name.length <= 60
        ? { value: { name } }
        : {
            issues: [
              {
                message: 'Le nom doit faire de 2 à 60 caractères.',
                path: ['name'],
              },
            ],
          };
    },
  },
};

export const addAnimal = serverFunction('demo.add-animal', inputSchema, {
  exposure: 'client',
  files: {
    photo: fileField({
      maxBytes: 200_000,
      accept: ['image/png', 'image/jpeg'],
    }),
  },
})
  .handler(async ({ input, files }) => {
    const extension = await imageExtension(files.photo);
    if (!extension) {
      return craftException(
        { _tag: 'NotAnImage', scope: 'ServerFunction' },
        undefined,
      );
    }
    return {
      name: input.name,
      storedAs: `${crypto.randomUUID()}.${extension}`,
    };
  })
  .exposeErrors({
    NotAnImage: () => ({ code: 'NOT_AN_IMAGE', status: 422 }),
  });
