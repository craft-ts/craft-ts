import { craftGen } from '@craft-ts/core';
import type { Result } from './search';

// Used when the main search chunk cannot be downloaded.
export const search = craftGen(function* (_q: string) {
  return [] as Result[];
});
