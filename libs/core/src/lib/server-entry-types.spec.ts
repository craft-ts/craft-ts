import { describe, expectTypeOf, it } from 'vitest';
import type { ServerFunctionDependency } from '../server';

describe('the types of the server entry point', () => {
  it('names the handle of a server function dependency', () => {
    const database: ServerFunctionDependency<string> = {};

    expectTypeOf(database).toExtend<object>();
  });
});
