/** What a list knows of a user. */
export type UserSummary = { readonly id: number; readonly name: string };

/** What a detail page knows of a user. */
export type User = UserSummary & { readonly email: string };

export type RenameUser = { readonly id: number; readonly name: string };

const INITIAL_USERS: Readonly<Record<number, User>> = {
  1: { id: 1, name: 'Leanne Graham', email: 'sincere@april.biz' },
  2: { id: 2, name: 'Ervin Howell', email: 'shanna@melissa.tv' },
  3: { id: 3, name: 'Clementine Bauch', email: 'nathan@yesenia.net' },
};

/**
 * The records of the server. They are not Craft state, as the ones of a real
 * server would not be: the app reaches them through a request.
 */
class UsersServer {
  #users = INITIAL_USERS;

  list(): readonly UserSummary[] {
    return Object.values(this.#users).map(({ id, name }) => ({ id, name }));
  }

  load(id: number): User {
    return this.#users[id];
  }

  rename({ id, name }: RenameUser): RenameUser {
    this.#users = { ...this.#users, [id]: { ...this.#users[id], name } };
    return { id, name };
  }

  reset(): void {
    this.#users = INITIAL_USERS;
  }
}

export const usersServer = new UsersServer();

/** An empty list, typed. */
export const NO_USERS: readonly UserSummary[] = [];
