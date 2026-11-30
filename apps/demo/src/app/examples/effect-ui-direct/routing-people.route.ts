/**
 * The URL contract of the "Routing" example.
 *
 * Effect UI declares `Route.make("/people", { search: { searchText } })` and
 * `Route.make("/people/:personId", { params: { personId } })`, then passes the
 * decoded route down as props. Craft declares the same two contracts as
 * primitives: `searchText` is a `queryParams` state and `personId` a
 * `pathParams` one, each handed to its page through an abstract service the
 * route provides.
 */
import {
  abstract,
  craftGen,
  craftService,
  pathParams,
  queryParams,
  type PathParamsRefOf,
} from '@craft-ts/core';

const textCodec = {
  decode: (value: string) => value,
  encode: (value: string) => value,
};

/** `?searchText=` — empty when absent. */
export const peopleQueryParams = craftGen(function* () {
  return yield* queryParams(
    'people',
    { state: { searchText: { fallbackValue: '', codec: textCodec } } },
    ({ patch }) => ({
      search: function* (searchText: string) {
        return yield* patch({ searchText });
      },
    }),
  );
});

type DirectPeopleQueryParamsRef = ReturnType<
  typeof peopleQueryParams
> extends Generator<infer _Yielded, infer Ref, infer _Next>
  ? Ref
  : never;

export const { DirectPeopleQueryParams, provideDirectPeopleQueryParams } = craftService(
  { name: 'DirectPeopleQueryParams', providedIn: 'abstract' },
  abstract<DirectPeopleQueryParamsRef>(),
);

/** `/people/:personId` */
export const personIdPathParam = pathParams('personId');

type DirectPersonIdPathParamsRef = PathParamsRefOf<typeof personIdPathParam>;

export const { DirectPersonIdPathParams, provideDirectPersonIdPathParams } = craftService(
  { name: 'DirectPersonIdPathParams', providedIn: 'abstract' },
  abstract<DirectPersonIdPathParamsRef>(),
);
