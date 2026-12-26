import { craftException, type StandardSchemaV1 } from '@craft-ts/core';
import { fileField, serverFunction } from '@craft-ts/core/server';
import { imageExtension } from './image-signature';

type Input = { readonly caption: string };

const inputSchema: StandardSchemaV1<Input, Input> = {
  '~standard': {
    version: 1,
    vendor: 'demo-ssr',
    types: undefined,
    validate: (value) =>
      typeof value === 'object' &&
      value !== null &&
      'caption' in value &&
      typeof value.caption === 'string' &&
      value.caption.length <= 120
        ? { value: { caption: value.caption } }
        : { issues: [{ message: 'caption: 120 characters at most' }] },
  },
};

export const uploadAvatar = serverFunction('demo.upload-avatar', inputSchema, {
  exposure: 'client',
  // `accept` only filters the type the browser announces: the handler still
  // reads the first bytes before trusting the content.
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
    // The stored name is chosen here: `declaredName` never names anything.
    return {
      storedAs: `${crypto.randomUUID()}.${extension}`,
      size: files.photo.size,
      caption: input.caption,
    };
  })
  .exposeErrors({
    NotAnImage: () => ({ code: 'NOT_AN_IMAGE', status: 422 }),
  });
