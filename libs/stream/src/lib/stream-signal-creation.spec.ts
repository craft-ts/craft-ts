import { describe, expect, it } from 'vitest';
import {
  CraftInjector,
  craftSignal,
  craftUse,
  runInCraftContext,
} from '@craft-ts/core';
import { ɵcraftWatch } from '@craft-ts/core/internal';
import { CraftTestBed } from '@craft-ts/core/testing';
import { fromSubscribable } from './sources';
import { streamSignal } from './stream-signal';

describe('declaring a streamSignal', () => {
  it('does not subscribe whoever declares it to what the stream reads', () => {
    const topic = craftSignal('users');
    let subscriptions = 0;
    let runs = 0;
    let latest: () => string | undefined = () => undefined;

    CraftTestBed.runInCraftContext(() => {
      const injector = CraftTestBed.inject(CraftInjector);
      ɵcraftWatch(() => {
        runs += 1;
        runInCraftContext(injector, () => {
          const messages = craftUse(
            streamSignal(
              'messages',
              fromSubscribable<string>({
                subscribe: (observer) => {
                  subscriptions += 1;
                  observer.next?.(`${topic()} connected`);
                  return { unsubscribe: () => undefined };
                },
              }),
            ),
          );
          latest = () => messages.value();
        });
      });
    });
    topic.set('teams');

    expect(runs).toBe(1);
    expect(subscriptions).toBe(1);
    expect(latest()).toBe('users connected');
  });
});
