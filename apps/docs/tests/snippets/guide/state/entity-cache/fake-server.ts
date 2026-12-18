export type UserSummary = { readonly id: number; readonly name: string };
export type User = UserSummary & { readonly email: string };

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A server that answers after a delay, and counts what it was asked. */
export class FakeServer {
  users: User[] = [
    { id: 1, name: 'Leanne', email: 'leanne@example.com' },
    { id: 2, name: 'Ervin', email: 'ervin@example.com' },
  ];
  detailRequests = 0;

  listUsers = async (): Promise<readonly UserSummary[]> => {
    await wait(100);
    return this.users.map(({ id, name }) => ({ id, name }));
  };

  loadUser = async (id: number): Promise<User> => {
    this.detailRequests++;
    await wait(100);
    return this.users.find((user) => user.id === id) as User;
  };

  renameUser = async (input: { id: number; name: string }) => {
    await wait(50);
    this.users = this.users.map((user) =>
      user.id === input.id ? { ...user, name: input.name } : user,
    );
    return input;
  };
}

export const server = new FakeServer();
