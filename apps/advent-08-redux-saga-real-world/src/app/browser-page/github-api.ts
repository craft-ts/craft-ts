/**
 * Upstream `services/api.js`: `callApi` and the four `fetch*` functions, as
 * Craft HTTP requests.
 *
 * `callApi` fetches, camelizes, normalizes with normalizr and turns any
 * failure into `{ error }` so the saga can `put` a FAILURE action. Here the
 * body is decoded into the same flat entities (`github.ts`), and a refusal is a
 * typed `craftException` the query reports. The request's `signal` goes to
 * `fetch`: a request nobody waits for any more is cancelled on the wire.
 *
 * Not ported: the 10 s `AbortSignal.timeout` (the page is not rendered on a
 * server) and the `Link` header — a success response does not expose its
 * headers, so a full page stands for "there is a next page" (`withNextPage`).
 */
import { craftException, craftGen, CraftHttpClient } from '@craft-ts/core';
import {
  decodeRepoBody,
  decodeRepoListBody,
  decodeUserBody,
  decodeUserListBody,
  detailPath,
  GITHUB_API,
  GITHUB_HEADERS,
  githubErrorMessage,
  listKey,
  pagePath,
  PAGE_SIZE,
  withNextPage,
  type DetailRequest,
  type LandedPage,
  type Normalized,
  type PageRequest,
} from './github';

/** `fetchUser` / `fetchRepo`: the profile or repo a page is about. */
export const fetchDetail = craftGen(function* (
  request: DetailRequest,
  signal: AbortSignal,
) {
  const decode = request.kind === 'user' ? decodeUserBody : decodeRepoBody;
  return yield* CraftHttpClient.get(({ response }) => ({
    url: `${GITHUB_API}${detailPath(request)}`,
    headers: GITHUB_HEADERS,
    signal,
    success: response({ decode: (body: unknown): Normalized => decode(body) }),
    exceptions: [
      function* ({ status, body }) {
        // GitHub's refusal, as upstream's `{ error: error.message }`.
        const httpStatus = yield* status();
        const payload = yield* body<unknown>();
        return craftException(
          { _tag: 'GithubRequestFailed', scope: 'GithubBrowser' },
          {
            status: httpStatus,
            message: githubErrorMessage(httpStatus, payload),
          },
        );
      },
    ],
  }));
});

/** `fetchStarred` / `fetchContributors`: one page of a list. */
export const fetchPage = craftGen(function* (
  request: PageRequest,
  signal: AbortSignal,
) {
  const decode =
    request.kind === 'starred' ? decodeRepoListBody : decodeUserListBody;
  return yield* CraftHttpClient.get(({ response }) => ({
    url: `${GITHUB_API}${pagePath(request)}`,
    params: { page: request.page, per_page: PAGE_SIZE },
    headers: GITHUB_HEADERS,
    signal,
    success: response({
      decode: (body: unknown): LandedPage => ({
        ...withNextPage(decode(body), request.page),
        key: listKey(request.kind, request.id),
      }),
    }),
    exceptions: [
      function* ({ status, body }) {
        // GitHub's refusal, as upstream's `{ error: error.message }`.
        const httpStatus = yield* status();
        const payload = yield* body<unknown>();
        return craftException(
          { _tag: 'GithubRequestFailed', scope: 'GithubBrowser' },
          {
            status: httpStatus,
            message: githubErrorMessage(httpStatus, payload),
          },
        );
      },
    ],
  }));
});
