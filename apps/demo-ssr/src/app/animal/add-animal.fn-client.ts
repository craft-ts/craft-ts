import { craftUnique, createServerFunctionClient } from '@craft-ts/core';
import type { addAnimal as ServerAddAnimal } from './add-animal.fn-serveur';

export const addAnimal = createServerFunctionClient<typeof ServerAddAnimal>(
  craftUnique('demo.add-animal'),
);
