/**
 * The URL contract of the "Routing" example.
 *
 * Effect UI declares `Route.make("/people", { search: { searchText } })` and
 * `Route.make("/people/:personId", { params: { personId } })`, then passes the
 * decoded route down as props. Craft declares the same two contracts as
 * primitives: `searchText` is a `queryParams` state and `personId` a
 * `pathParams` one, each listed on its route and read by its page with
 * `yield* definition()`.
 */
import {
  type AnyCraftException,
  craftException,
  craftMethod,
  pathParams,
  routeQueryParams,
} from '@craft-ts/core';

const textCodec = {
  decode: (value: string) => value,
  encode: (value: string) => value,
};

/** `?searchText=` — empty when absent. */
export const peopleQueryParams = routeQueryParams(
  'effectPeople',
  { state: { searchText: { fallbackValue: '', codec: textCodec } } },
  function* ({ patch }) {
    yield* craftMethod('search', function* (searchText: string) {
      return yield* patch({ searchText });
    });
  },
);

/**
 * `/people/:personId`: an `Int`, as in Effect UI. A segment that is not one
 * never reaches the page: the route's handlers send it back to the list.
 */
export const personIdPathParam = pathParams('personId', {
  codec: {
    decode: (raw: string): number | AnyCraftException =>
      /^\d+$/.test(raw)
        ? Number(raw)
        : craftException(
            { _tag: 'INVALID_PERSON_ID', scope: 'parse' },
            { raw },
          ),
    encode: (id: number) => String(id),
  },
});
