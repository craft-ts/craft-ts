// The server of the example: every tab reads and writes the same list.
const animals = ['heron'];

export const api = {
  list: async () => [...animals],
  add: async (name: string) => {
    animals.push(name);
    return name;
  },
};
