import { describe, expect, it } from 'vitest';
import {
  askMore,
  decodeRepoBody,
  decodeRepoListBody,
  decodeUserBody,
  decodeUserListBody,
  detailToLoad,
  githubErrorMessage,
  lacksFields,
  landPage,
  listMode,
  mergeEntities,
  NO_CACHE,
  NO_ENTITIES,
  PAGE_SIZE,
  pageToLoad,
  parsePlace,
  storeDetail,
  storePage,
  withNextPage,
} from './github';

const repoJson = (
  owner: string,
  name: string,
  description?: string | null,
) => ({
  full_name: `${owner}/${name}`,
  name,
  ...(description === undefined ? {} : { description }),
  owner: { login: owner, avatar_url: `https://avatars/${owner}` },
});

describe('decoding (normalizr + humps)', () => {
  it('keeps `name` out of a stub so the cache can tell it from a profile', () => {
    const stub = decodeUserListBody([
      { login: 'acdlite', avatar_url: 'a.png' },
    ]);
    expect(stub.entities.users['acdlite']).toEqual({
      login: 'acdlite',
      avatarUrl: 'a.png',
    });
    const profile = decodeUserBody({
      login: 'acdlite',
      avatar_url: 'a.png',
      name: 'Andrew Clark',
    });
    expect(profile.entities.users['acdlite']?.name).toBe('Andrew Clark');
    expect(profile.ids).toEqual(['acdlite']);
  });

  it('normalizes a repo with its owner, and keeps a null description', () => {
    const { entities, ids } = decodeRepoBody(
      repoJson('facebook', 'react', null),
    );
    expect(ids).toEqual(['facebook/react']);
    expect(entities.repos['facebook/react']).toEqual({
      fullName: 'facebook/react',
      name: 'react',
      owner: 'facebook',
      description: null,
    });
    expect(entities.users['facebook']).toEqual({
      login: 'facebook',
      avatarUrl: 'https://avatars/facebook',
    });
  });

  it('flattens a list of repos into repos and owners, in order', () => {
    const { entities, ids } = decodeRepoListBody([
      repoJson('facebook', 'react', 'UI'),
      repoJson('reduxjs', 'redux'),
    ]);
    expect(ids).toEqual(['facebook/react', 'reduxjs/redux']);
    expect(Object.keys(entities.users)).toEqual(['facebook', 'reduxjs']);
    expect('description' in (entities.repos['reduxjs/redux'] ?? {})).toBe(
      false,
    );
  });

  it('reads an empty body (GitHub answers 204) as an empty list', () => {
    expect(decodeUserListBody(null).ids).toEqual([]);
  });

  it('a full page means there may be a next one', () => {
    const full = decodeUserListBody(
      Array.from({ length: PAGE_SIZE }, (_, index) => ({ login: `u${index}` })),
    );
    expect(withNextPage(full, 1).nextPage).toBe(2);
    expect(withNextPage(decodeUserListBody([{ login: 'a' }]), 3).nextPage).toBe(
      null,
    );
  });
});

describe('the cache', () => {
  it('merges key by key: a profile completes a stub, a stub never erases it', () => {
    const stub = decodeUserListBody([{ login: 'a', avatar_url: 'x' }]).entities;
    const profile = decodeUserBody({
      login: 'a',
      avatar_url: 'x',
      name: 'A',
    }).entities;
    const merged = mergeEntities(stub, profile);
    expect(merged.users['a']?.name).toBe('A');
    expect(mergeEntities(merged, stub).users['a']?.name).toBe('A');
    expect(mergeEntities(NO_ENTITIES, NO_ENTITIES)).toEqual(NO_ENTITIES);
  });

  it('lacksFields is the saga’s `requiredFields.some(!hasOwnProperty)`', () => {
    expect(lacksFields(undefined, ['name'])).toBe(true);
    expect(lacksFields({ login: 'a' }, ['name'])).toBe(true);
    expect(lacksFields({ login: 'a', name: null }, ['name'])).toBe(false);
  });

  it('fetches a user page only while the profile is a stub', () => {
    const place = parsePlace('acdlite');
    const stub = decodeUserListBody([{ login: 'acdlite' }]).entities;
    expect(detailToLoad(place, NO_ENTITIES)).toEqual({
      kind: 'user',
      id: 'acdlite',
    });
    expect(detailToLoad(place, stub)).toEqual({ kind: 'user', id: 'acdlite' });
    expect(
      detailToLoad(
        place,
        mergeEntities(
          stub,
          decodeUserBody({ login: 'acdlite', name: 'Andrew' }).entities,
        ),
      ),
    ).toBeUndefined();
  });

  it('a repo that came with a list already has its description', () => {
    const fromList = decodeRepoListBody([
      repoJson('facebook', 'react', 'UI'),
    ]).entities;
    expect(
      detailToLoad(parsePlace('facebook/react'), fromList),
    ).toBeUndefined();
    expect(detailToLoad(parsePlace('facebook/react'), NO_ENTITIES)).toEqual({
      kind: 'repo',
      id: 'facebook/react',
    });
  });

  it('lands pages: ids are united, the page count grows', () => {
    const first = withNextPage(
      decodeUserListBody(
        Array.from({ length: PAGE_SIZE }, (_, index) => ({
          login: `u${index}`,
        })),
      ),
      1,
    );
    const lists = landPage({}, { ...first, key: 'contributors:a/b' });
    const again = landPage(lists, {
      ...withNextPage(decodeUserListBody([{ login: 'u0' }, { login: 'z' }]), 2),
      key: 'contributors:a/b',
    });
    expect(again['contributors:a/b']?.pageCount).toBe(2);
    expect(again['contributors:a/b']?.ids).toHaveLength(PAGE_SIZE + 1);
    expect(again['contributors:a/b']?.nextPage).toBe(null);
  });

  it('asks for the next page of a list only after "Load More"', () => {
    const place = parsePlace('gaearon');
    expect(pageToLoad(place, {}, {})).toEqual({
      kind: 'starred',
      id: 'gaearon',
      page: 1,
    });
    const landed = storePage(
      NO_CACHE,
      {
        ...withNextPage(
          decodeRepoListBody(
            Array.from({ length: PAGE_SIZE }, (_, index) =>
              repoJson('o', `r${index}`, 'd'),
            ),
          ),
          1,
        ),
        key: 'starred:gaearon',
      },
      'GET users/gaearon/starred?page=1',
    );
    expect(pageToLoad(place, landed.lists, landed.wanted)).toBeUndefined();
    const more = askMore(landed, 'starred', 'gaearon');
    expect(pageToLoad(place, more.lists, more.wanted)).toEqual({
      kind: 'starred',
      id: 'gaearon',
      page: 2,
    });
  });

  it('records each request in the journal, newest ids last', () => {
    const cache = storeDetail(
      NO_CACHE,
      decodeUserBody({ login: 'a' }),
      'GET users/a',
    );
    expect(cache.journal).toEqual([
      { id: 1, label: 'GET users/a', outcome: 'sent', detail: '200' },
    ]);
  });
});

describe('places and messages', () => {
  it('reads the Explore value like the routes /:login and /:login/:name', () => {
    expect(parsePlace('')).toEqual({ kind: 'idle' });
    expect(parsePlace(' /gaearon ')).toEqual({
      kind: 'user',
      login: 'gaearon',
    });
    expect(parsePlace('facebook/react')).toEqual({
      kind: 'repo',
      login: 'facebook',
      name: 'react',
      fullName: 'facebook/react',
    });
    expect(parsePlace('dependabot[bot]').kind).toBe('user');
    expect(parsePlace('a/b/c').kind).toBe('invalid');
    expect(parsePlace('robots.txt').kind).toBe('invalid');
    expect(parsePlace('a/').kind).toBe('invalid');
  });

  it('uses GitHub’s message, then the status', () => {
    expect(githubErrorMessage(404, { message: 'Not Found' })).toBe('Not Found');
    expect(githubErrorMessage(500, null)).toBe('HTTP Error: 500');
  });

  it('List.jsx: loading, nothing here, items', () => {
    expect(listMode(0, true, undefined)).toBe('loading');
    expect(listMode(0, false, null)).toBe('empty');
    expect(listMode(3, false, null)).toBe('items');
    expect(listMode(0, false, 2)).toBe('items');
  });
});
