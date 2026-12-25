export type Task = {
  readonly id: number;
  readonly title: string;
  readonly done: boolean;
};

export const initialTasks: Task[] = [
  { id: 1, title: 'Read step 1', done: true },
  { id: 2, title: 'Add a task', done: false },
];
