import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CraftTestBed } from '@craft-ts/core/testing';
import { craftUse } from '@craft-ts/core';
import { server } from './entity-cache/fake-server';
import { provideUsersCache } from './entity-cache/users-cache';
import { UsersList, provideUsersList } from './entity-cache/users-list';
import {
  RenameUser,
  UserDetail,
  provideRenameUser,
  provideUserDetail,
} from './entity-cache/user-detail';

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  vi.useFakeTimers();
  server.detailRequests = 0;
});
afterEach(() => {
  vi.useRealTimers();
  CraftTestBed.resetTestingModule();
});

it('shows the listed user at once on its page, and a rename reaches the list', async () => {
  CraftTestBed.configureTestingModule({
    providers: [
      provideUsersCache(),
      provideUsersList(),
      provideRenameUser(),
      provideUserDetail(),
    ],
  });

  await CraftTestBed.runInCraftContext(async () => {
    const { usersRequest } = craftUse(UsersList());
    await vi.advanceTimersByTimeAsync(100);
    expect(craftUse(usersRequest.entities())).toHaveLength(2);

    // The page opens: the summary of the list is there before the loader answers.
    const { userRequest } = craftUse(UserDetail());
    expect(craftUse(userRequest.entity())).toEqual({ id: 2, name: 'Ervin' });
    await vi.advanceTimersByTimeAsync(100);
    expect(server.detailRequests).toBe(1);
    expect(craftUse(userRequest.entity())?.name).toBe('Ervin');

    // Renamed from the detail: the list shows it without loading again.
    craftUse(RenameUser()).rename.mutate({ id: 2, name: 'Ervin Howell' });
    await vi.advanceTimersByTimeAsync(50);
    expect(craftUse(usersRequest.entities())[1]).toMatchObject({
      id: 2,
      name: 'Ervin Howell',
    });
  });
});
