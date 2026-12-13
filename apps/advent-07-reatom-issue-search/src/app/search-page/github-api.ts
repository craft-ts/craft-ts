/**
 * Upstream `api/github.ts` `searchIssues`, as a Craft HTTP request.
 *
 * Reatom reads the abort signal of the running computation from a context
 * variable (`abortVar.get()?.signal`) and passes it to `fetch`. Here the query
 * loader receives its `abortSignal` and hands it to `CraftHttpClient`: when the
 * filters change, the superseded search is aborted on the wire.
 *
 * Not ported: the OpenTelemetry span (`otel.withOTel({ kind: 'client' })`) and
 * the `traceparent` allowlist — GitHub never received it upstream either.
 */
import { craftException, craftGen, CraftHttpClient } from '@craft-ts/core';
import {
  decodeIssuesResponse,
  GITHUB_SEARCH_URL,
  githubErrorMessage,
  githubHeaders,
  searchParams,
  type SearchRequest,
} from './github';

export const searchIssues = craftGen(function* (
  request: SearchRequest,
  signal: AbortSignal,
) {
  return yield* CraftHttpClient.get(({ response }) => ({
    url: GITHUB_SEARCH_URL,
    params: searchParams(request.filters),
    headers: githubHeaders(request.token),
    signal,
    success: response({ decode: decodeIssuesResponse }),
    exceptions: [
      function* ({ status, body }) {
        const httpStatus = yield* status();
        const payload = yield* body<unknown>();
        return craftException(
          { _tag: 'GithubSearchFailed', scope: 'GitHubSearch' },
          {
            status: httpStatus,
            message: githubErrorMessage(httpStatus, payload),
          },
        );
      },
    ],
  }));
});
