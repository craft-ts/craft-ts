/**
 * The playground's pretend server. Its rows live here, behind the API, the way
 * a database lives behind a real backend: the app never holds them as its own
 * state, it only reads what `ApiService` returns.
 */
export type Todo = {
  id: number;
  title: string;
  completed: boolean;
};

const rows: Todo[] = [
  { id: 1, title: 'Learn @craft-ts', completed: false },
  { id: 2, title: 'Build a playground', completed: true },
  { id: 3, title: 'Share on StackBlitz', completed: false },
];

// Every answer is a fresh object, as a server's JSON would be: a toggled todo
// is then a new item, and its row renders the change.
export const todoServer = {
  list: (): Todo[] => rows.map((todo) => ({ ...todo })),
  find: (id: number): Todo | undefined => {
    const todo = rows.find((row) => row.id === id);
    return todo && { ...todo };
  },
  insert: (todo: Todo): Todo => {
    rows.push({ ...todo });
    return { ...todo };
  },
  toggle: (id: number): Todo | undefined => {
    const todo = rows.find((row) => row.id === id);
    if (!todo) return undefined;
    todo.completed = !todo.completed;
    return { ...todo };
  },
  remove: (id: number): Todo | undefined => {
    const index = rows.findIndex((row) => row.id === id);
    return index === -1 ? undefined : rows.splice(index, 1)[0];
  },
};
