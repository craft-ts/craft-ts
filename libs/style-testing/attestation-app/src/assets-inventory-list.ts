import {
  craftComponent,
  forNode,
  li,
  small,
  strong,
  ul,
  type Input,
} from '@craft-ts/component';
import {
  craftComputed,
  craftService,
  withProviders,
  type CraftServiceInput,
} from '@craft-ts/core';
import type { Messages } from './messages';
import { inventory } from './review-inventory.style';

export interface VisualAssetEntry {
  readonly evidence: string;
  readonly scenarios: readonly unknown[];
}

const { AssetsInventoryView, provideAssetsInventoryView } = craftService(
  { name: 'assetsInventoryView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: {
      readonly assets: CraftServiceInput<readonly VisualAssetEntry[]>;
    };
  }) {
    yield* craftComputed('rows', function* () {
      return (yield* inputs.$provided.assets()).map((asset) => ({
        ...asset,
        scenarioCountLabel: `${asset.scenarios.length} scenario(s)`,
      }));
    });
  },
);

/** The flat list of visual-evidence assets, one row per screenshot family. */
export const AssetsInventoryList = craftComponent(
  'AssetsInventoryList',
  function* ({
    t,
  }: {
    readonly assets: Input<readonly VisualAssetEntry[]>;
    readonly t: Input<Messages>;
  }) {
    return ul(
      { class: inventory.list },
      forNode(
        AssetsInventoryView.rows,
        {
          track: (asset) => asset.evidence,
          empty: () =>
            li(function* () {
              return (yield* t()).noInventory;
            }),
        },
        (asset) =>
          li({ class: inventory.entry }, [
            strong(function* () {
              return (yield* asset()).evidence;
            }),
            small(function* () {
              return (yield* asset()).scenarioCountLabel;
            }),
          ]),
      ),
    );
  },
).pipe(withProviders(({ assets }) => [provideAssetsInventoryView({ assets })]));
