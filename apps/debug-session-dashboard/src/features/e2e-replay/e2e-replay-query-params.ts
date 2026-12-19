import { queryParams } from '@craft-ts/core';

export const E2eReplayQueryParams = queryParams('e2eReplay', {
  state: {
    source: {
      fallbackValue: '',
      codec: {
        decode: (value: string) => value,
        encode: (value: string) => value,
      },
    },
  },
});
