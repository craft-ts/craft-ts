import type { AuthenticatedUser } from '../shared/authenticated-user';

/** The user this browser runs as; provided with `provideCurrentUser`. */
export const clientAuthenticatedUser: AuthenticatedUser = {
  id: 'user-ada',
  databaseId: 'demo-database',
  role: 'admin',
};
