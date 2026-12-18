// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CraftTestBed } from '@craft-ts/core/testing';
import { craftUse } from '@craft-ts/core';
import { server } from './entity-cache/fake-server';
import {
  providePersistence,
  provideStoredUsersCache,
} from './entity-cache/stored-users-cache';
import {
  StoredUsersList,
  provideStoredUsersList,
} from './entity-cache/stored-users-list';
import {
  StoredUserDetail,
  provideStoredUserDetail,
} from './entity-cache/stored-user-detail';

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  localStorage.clear();
  vi.useFakeTimers();
  server.detailRequests = 0;
});
afterEach(() => {
  vi.useRealTimers();
  CraftTestBed.resetTestingModule();
  localStorage.clear();
});

const visit = () =>
  CraftTestBed.configureTestingModule({
    providers: [
      ...providePersistence(),
      provideStoredUsersCache(),
      provideStoredUsersList(),
      provideStoredUserDetail(),
    ],
  });

it('keeps the cache for the next visit, where it only seeds', async () => {
  visit();
  await CraftTestBed.runInCraftContext(async () => {
    craftUse(StoredUsersList());
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(localStorage.getItem('craft-ts-app-resource-users')).toContain(
    'Ervin',
  );

  // The next visit: a new injector, the same storage.
  CraftTestBed.resetTestingModule();
  visit();
  await CraftTestBed.runInCraftContext(async () => {
    const { usersRequest } = craftUse(StoredUsersList());
    const { userRequest } = craftUse(StoredUserDetail());

    // The detail starts from the stored user, and still loads…
    expect(craftUse(userRequest.entity())).toEqual({ id: 2, name: 'Ervin' });
    expect(craftUse(userRequest.status())).toBe('loading');
    // …while the list is not brought back: it loads its own rows.
    expect(craftUse(usersRequest.entities())).toEqual([]);

    await vi.advanceTimersByTimeAsync(100);
    expect(server.detailRequests).toBe(1);
    expect(craftUse(userRequest.entity())).toEqual({
      id: 2,
      name: 'Ervin',
      email: 'ervin@example.com',
    });
  });
});
