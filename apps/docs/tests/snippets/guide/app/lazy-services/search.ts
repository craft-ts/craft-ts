// #region module
// search.ts (its own chunk)
import { craftException, craftGen } from '@craft-ts/core';

export type Result = { readonly id: string; readonly label: string };

export const search = craftGen(function* (q: string) {
  if (q === '') return craftException({ _tag: 'E1' });
  if (q === '?') return craftException({ _tag: 'E2' });
  return [{ id: q, label: `Result for ${q}` }] as Result[];
});
// #endregion module
