import { craftMethod, queryParams } from '@craft-ts/core';

const textCodec = {
  decode: (value: string) => value,
  encode: (value: string) => value,
};

export const effectPeopleQueryParams = queryParams(
  'effectPeople',
  { state: { searchText: { fallbackValue: '', codec: textCodec } } },
  function* ({ patch }) {
    yield* craftMethod('search', function* (searchText: string) {
      return yield* patch({ searchText });
    });
  },
);

export { effectPeopleQueryParams as EffectPeopleQueryParams };
