// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region skeleton
import {
  craftComponent,
  heading,
  loadCraftComponent,
  span,
  type Input,
} from '@craft-ts/component';
import {
  craftComputed,
  craftRoute,
  craftRoutes,
  craftService,
  viewTransitionPayload,
  withProviders,
  type CraftServiceInput,
} from '@craft-ts/core';

const PhotoDetail = craftComponent('PhotoDetail', () => heading('Photo'));

export const { photosRoutes, injectPhotosPhotoIdViewTransition } = craftRoutes(
  'photos',
  [
    craftRoute(':photoId', {
      ...loadCraftComponent(async () => PhotoDetail),
      withLoaderViewTransitionImage: viewTransitionPayload<{
        name: string;
        image: string | null;
      }>(),
    }),
  ],
);

const { PhotoSkeletonView, providePhotoSkeletonView } = craftService(
  { name: 'photoSkeletonView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: { readonly photoId: CraftServiceInput<string> };
  }) {
    // Signal<{ name: string; image: string | null } | null>, typed by the route.
    const viewTransition = injectPhotosPhotoIdViewTransition();
    yield* craftComputed('title', function* () {
      return (
        viewTransition()?.name ?? `photo-${yield* inputs.$provided.photoId()}`
      );
    });
  },
);

export default craftComponent(
  'PhotoSkeleton',
  // `photoId` is bound by the route.
  (_inputs: { readonly photoId: Input<string> }) =>
    span(PhotoSkeletonView.title),
).pipe(withProviders(({ photoId }) => [providePhotoSkeletonView({ photoId })]));
// #endregion skeleton

describe('guide/routing/pending-ui.md #skeleton', () => {
  it('declares the route that types the payload', () => {
    expect(photosRoutes.toRoutes()).toHaveLength(1);
  });
});
