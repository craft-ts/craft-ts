import { craftException, type StandardSchemaV1 } from '@craft-ts/core';
import { fileField, serverFunction } from '@craft-ts/core/server';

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

const SIGNATURES = [
  { extension: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { extension: 'jpg', bytes: [0xff, 0xd8, 0xff] },
];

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
    const head = new Uint8Array(
      await files.photo.arrayBuffer(),
      0,
      Math.min(8, files.photo.size),
    );
    const format = SIGNATURES.find(({ bytes }) =>
      bytes.every((byte, index) => head[index] === byte),
    );
    if (!format) {
      return craftException(
        { _tag: 'NotAnImage', scope: 'ServerFunction' },
        undefined,
      );
    }
    // The stored name is chosen here: `declaredName` never names anything.
    return {
      storedAs: `${crypto.randomUUID()}.${format.extension}`,
      size: files.photo.size,
      caption: input.caption,
    };
  })
  .exposeErrors({
    NotAnImage: () => ({ code: 'NOT_AN_IMAGE', status: 422 }),
  });
