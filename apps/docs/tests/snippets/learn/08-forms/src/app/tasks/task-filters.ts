import { craftMethod, queryParamCodec, queryParams } from '@craft-ts/core';

export const taskFilters = queryParams(
  'taskFilters',
  {
    state: {
      show: {
        fallbackValue: 'all',
        codec: queryParamCodec.literal(['all', 'open', 'done']),
      },
    },
  },
  function* ({ patch }) {
    yield* craftMethod('showAll', () => patch({ show: 'all' }));
    yield* craftMethod('showOpen', () => patch({ show: 'open' }));
    yield* craftMethod('showDone', () => patch({ show: 'done' }));
  },
);
