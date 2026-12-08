/**
 * The style package restates the render-tree channel protocol instead of
 * importing it from `@craft-ts/core` (see `libs/style/src/lib/channels.ts`).
 *
 * This spec is the lockstep: if the core changes a key or a shape, a style
 * class stops carrying channels the renderer can read — silently, because the
 * carrier is optional. Every assertion below would then turn red.
 */
import { describe, expect, it } from 'vitest';
import type { Equal, Expect } from 'test-type';
import type {
  ChannelsOf,
  CraftChannelsCarrier,
  CraftRequirement,
  EmptyChannels,
} from '@craft-ts/core';
import { div, span } from '@craft-ts/component';
import {
  craftStyles,
  display,
  provides,
  requires,
  scrollPort,
} from '@craft-ts/style';
import type { CraftClass, Obligation } from '@craft-ts/style';

const sheet = craftStyles('channelsContract', {
  needs: [requires(scrollPort.block), display.block],
  owns: [provides(scrollPort.block), display.block],
});

describe('style channels are the core channels', () => {
  it('a requirement built by style is the requirement the core reads', () => {
    type FromStyle = Obligation<'scrollPort.block', 'why'>;
    type FromCore = CraftRequirement<'scrollPort.block', 'why'>;
    type _same = Expect<Equal<FromStyle, FromCore>>;
    expect(true).toBe(true);
  });

  it('the core reads the channels a style class carries', () => {
    type Read = ChannelsOf<typeof sheet.needs>['obligations'];
    type _open = Expect<
      Equal<
        Read,
        Obligation<'scrollPort.block', typeof scrollPort.block.explain>
      >
    >;
    type Carrier = CraftChannelsCarrier<EmptyChannels>;
    // A class without obligations still satisfies the core's carrier.
    const plain: Carrier = '' as CraftClass;
    expect(plain).toBe('');
  });

  it('obligations raised by a style class cancel in the render tree', () => {
    const open = div([span({ class: sheet.needs })]);
    const closed = div({ class: sheet.owns }, [span({ class: sheet.needs })]);
    type Open = ChannelsOf<typeof open>['obligations'];
    type Closed = ChannelsOf<typeof closed>['obligations'];
    type _stillOpen = Expect<
      Equal<
        Open,
        Obligation<'scrollPort.block', typeof scrollPort.block.explain>
      >
    >;
    type _discharged = Expect<Equal<Closed, never>>;
    expect(closed).not.toEqual(open);
  });
});
