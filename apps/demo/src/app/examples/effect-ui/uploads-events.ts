/**
 * The one event the upload page broadcasts: "cancel everything". It is a
 * source of its own so each upload row can react to it without the page
 * knowing which rows exist.
 */
import { craftService, source$ } from '@craft-ts/core';

export const { UploadsEvents, provideUploadsEvents } = craftService(
  { name: 'uploadsEvents', providedIn: 'toProvide' },
  function* () {
    yield* source$<void, 'cancelAll$'>('cancelAll$');
  },
);
