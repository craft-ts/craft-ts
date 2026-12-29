// oxlint-disable-next-line @nx/enforce-module-boundaries -- this fixture stands for a library built on Craft, so it imports the package, not its sources.
import {
  craftComponent,
  a,
  div,
  renameNavigations,
  sealComponent,
} from '@craft-ts/component';
export type Ticket = { readonly id: 'a' };
const ticket: Ticket = { id: 'a' };
export const LibraryCard = craftComponent('RvLibraryCard', () =>
  div([a('old', { data: ticket }, 'A')]).pipe(renameNavigations({ old: 'x' })),
);
export const LibraryPanel = sealComponent(
  craftComponent('RvLibraryPanel', () => LibraryCard()),
);
