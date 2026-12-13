import { describe, expect, it } from 'vitest';
import {
  decodeIssuesResponse,
  DEFAULT_FILTERS,
  failureMessage,
  filterCodecs,
  foundLabel,
  githubErrorMessage,
  githubHeaders,
  rangeLabel,
  sameSearch,
  searchParams,
  searchQualifiers,
  toggleLabel,
  totalPages,
} from './github';

describe('searchIssues (upstream api/github.ts)', () => {
  it('builds the q qualifiers in upstream order', () => {
    expect(
      searchQualifiers({
        ...DEFAULT_FILTERS,
        query: 'leak',
        state: 'closed',
        labels: ['bug', 'help wanted'],
        language: 'TypeScript',
        author: 'alice',
        assignee: 'bob',
        mentions: 'carol',
      }),
    ).toBe(
      'leak state:closed label:"bug" label:"help wanted" language:TypeScript author:alice assignee:bob mentions:carol',
    );
  });

  it('adds page, per_page, sort and order; a cleared sort is left out', () => {
    expect(
      searchParams({ ...DEFAULT_FILTERS, query: 'x', page: 3 }).toString(),
    ).toBe('q=x+state%3Aopen&page=3&per_page=10&sort=updated&order=asc');
    expect(
      searchParams({ ...DEFAULT_FILTERS, query: 'x', sort: '' }).toString(),
    ).toBe('q=x+state%3Aopen&page=1&per_page=10&order=asc');
  });

  it('sends the token only when there is one', () => {
    expect(githubHeaders('')).toEqual({
      Accept: 'application/vnd.github.v3+json',
    });
    expect(githubHeaders('t0k')).toEqual({
      Accept: 'application/vnd.github.v3+json',
      Authorization: 'Bearer t0k',
    });
  });

  it('decodes a response and adds the repository (enhanceIssue)', () => {
    const decoded = decodeIssuesResponse({
      total_count: 1,
      incomplete_results: false,
      items: [
        {
          id: 7,
          number: 42,
          title: 'Leak',
          repository_url: 'https://api.github.com/repos/reatom/reatom',
          user: { login: 'alice' },
          labels: [{ id: 1, name: 'bug', color: 'd73a4a' }],
        },
      ],
    });
    expect(decoded.items[0]?.repository).toEqual({
      name: 'reatom',
      full_name: 'reatom/reatom',
      html_url: 'https://github.com/reatom/reatom',
    });
    expect(decoded.items[0]?.labels.map((label) => label.name)).toEqual([
      'bug',
    ]);
    expect(decodeIssuesResponse('oops').items).toEqual([]);
  });

  it('prefers GitHub’s message to the status', () => {
    expect(
      githubErrorMessage(403, { message: 'API rate limit exceeded' }),
    ).toBe('API rate limit exceeded');
    expect(githubErrorMessage(500, 'boom')).toBe('HTTP Error: 500');
    expect(
      failureMessage({ _tag: 'GithubSearchFailed', payload: { message: 'm' } }),
    ).toBe('m');
    expect(failureMessage({ _tag: 'HttpError', payload: {} })).toBe(
      'HttpError',
    );
    expect(failureMessage(undefined)).toBe('');
  });
});

describe('filters', () => {
  it('decodes the URL, falling back to the upstream initial values', () => {
    expect(filterCodecs.state.decode('closed')).toBe('closed');
    expect(filterCodecs.state.decode('nope')).toBe('open');
    expect(filterCodecs.labels.decode('bug,nope,help wanted')).toEqual([
      'bug',
      'help wanted',
    ]);
    expect(filterCodecs.page.decode('0')).toBe(1);
    expect(filterCodecs.page.decode('7')).toBe(7);
    expect(filterCodecs.perPage.decode('20')).toBe(20);
    expect(filterCodecs.perPage.decode('13')).toBe(10);
    expect(filterCodecs.sort.decode('')).toBe('');
  });

  it('toggles a label in the multi-select value', () => {
    expect(toggleLabel(['bug'], 'enhancement')).toEqual(['bug', 'enhancement']);
    expect(toggleLabel(['bug', 'enhancement'], 'bug')).toEqual(['enhancement']);
  });

  it('compares two filters by the request they build', () => {
    const a = { ...DEFAULT_FILTERS, query: 'x', labels: ['bug'] };
    expect(sameSearch(a, { ...a, labels: ['bug'] })).toBe(true);
    expect(sameSearch(a, { ...a, page: 2 })).toBe(false);
  });
});

describe('Pagination and SearchPage labels', () => {
  it('caps the pages at 100 (GitHub API limit)', () => {
    expect(totalPages(95, 10)).toBe(10);
    expect(totalPages(50_000, 10)).toBe(100);
  });

  it('prints the range and the count', () => {
    expect(rangeLabel(2, 10, 25)).toBe('Showing 11-20 of 25 results');
    expect(rangeLabel(3, 10, 25)).toBe('Showing 21-25 of 25 results');
    expect(foundLabel(12345, 'leak')).toBe('Found 12,345 issues for "leak"');
  });
});
