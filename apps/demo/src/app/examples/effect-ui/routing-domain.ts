/** The directory behind the Effect UI "Routing" example: people, searched by name or role. */
export type Person = {
  readonly id: number;
  readonly name: string;
  readonly role: string;
};

const PEOPLE: readonly Person[] = [
  { id: 1, name: 'Alice Johnson', role: 'Designer' },
  { id: 2, name: 'Bob Smith', role: 'Developer' },
  { id: 3, name: 'Carol Davis', role: 'Manager' },
  { id: 4, name: 'David Wilson', role: 'Developer' },
  { id: 5, name: 'Eva Brown', role: 'Designer' },
];

const SEARCH_HISTORY_LIMIT = 5;

export const searchPeople = (searchText: string): readonly Person[] => {
  const query = searchText.toLowerCase();
  return PEOPLE.filter(
    (person) =>
      person.name.toLowerCase().includes(query) ||
      person.role.toLowerCase().includes(query),
  );
};

export const findPerson = (id: number): Person | undefined =>
  PEOPLE.find((person) => person.id === id);

/** The latest searches, most recent first, without duplicates. */
export const addSearchToHistory = (
  history: readonly string[],
  searchText: string,
): readonly string[] =>
  searchText === ''
    ? history
    : [searchText, ...history.filter((term) => term !== searchText)].slice(
        0,
        SEARCH_HISTORY_LIMIT,
      );
