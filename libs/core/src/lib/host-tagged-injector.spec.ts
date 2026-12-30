import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { craftMethod } from './craft-method';
import {
  ɵHOST_TAG_LIST,
  ɵcreateHostTaggedInjector,
  ɵinjectHostName,
} from './craft-service';
import { craftUse } from './craft-use';
import {
  CraftInjector,
  CraftToken,
  DestroyRef,
  effect,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { craftSignal } from './host/craft-signal';
import { CraftTestBed } from './host/craft-test-bed';
import { mutation } from './mutation';
import { state } from './state';

const onDestroy = (log: string[], name: string) =>
  inject(DestroyRef).onDestroy(() => log.push(name));

/** A root with two callbacks of its own around a state, its method and another state. */
function build(log: string[]): void {
  onDestroy(log, 'root 1');
  const first = craftUse(
    state('first', 0, function* () {
      onDestroy(log, 'first');
      yield* craftMethod('open', () => {
        onDestroy(log, 'method');
      });
    }),
  );
  craftUse(first.open());
  onDestroy(log, 'root 2');
  craftUse(
    state('second', 0, function* () {
      onDestroy(log, 'second');
    }),
  );
}

describe('the destruction of host-tagged injectors', () => {
  afterEach(() => {
    CraftTestBed.resetTestingModule();
  });

  it('destroys what a state holds before its owner, in creation order', () => {
    const log: string[] = [];
    const app = CraftInjector.create({ providers: [] });
    runInCraftContext(app, () => build(log));

    app.destroy();

    expect(log).toEqual(['method', 'first', 'second', 'root 1', 'root 2']);
  });

  it('keeps that order in a child injector destroyed on its own', () => {
    const log: string[] = [];
    const app = CraftInjector.create({ providers: [] });
    const view = CraftInjector.create({ providers: [], parent: app });
    onTestFinished(() => app.destroy());
    runInCraftContext(app, () => onDestroy(log, 'app'));
    runInCraftContext(view, () => build(log));

    view.destroy();

    expect(log).toEqual(['method', 'first', 'second', 'root 1', 'root 2']);
  });

  it('stops the effects of a state before its owner is told', () => {
    const runs: number[] = [];
    const source = craftSignal(0);
    const app = CraftInjector.create({ providers: [] });
    runInCraftContext(app, () => {
      craftUse(
        state('watching', 0, function* () {
          effect(() => {
            runs.push(source());
          });
        }),
      );
      inject(DestroyRef).onDestroy(() => source.set(1));
    });

    app.destroy();

    expect(runs).toEqual([0]);
  });

  // CraftTestBed closes the DestroyRef of its root before its injector: what is
  // under it ends from that ref, between the callbacks registered around it.
  it('ends what a state holds in registration order under CraftTestBed', () => {
    const log: string[] = [];
    CraftTestBed.runInCraftContext(() => build(log));

    CraftTestBed.resetTestingModule();

    expect(log).toEqual(['root 1', 'method', 'first', 'root 2', 'second']);
  });

  it('ends what a mutation holds before a later CraftTestBed root callback', () => {
    const log: string[] = [];
    CraftTestBed.runInCraftContext(() => {
      craftUse(
        mutation(
          'save',
          {
            method: (id: number) => id,
            loader: function* ({ params }) {
              return params;
            },
          },
          function* () {
            onDestroy(log, 'save');
          },
        ),
      );
      onDestroy(log, 'root');
    });

    CraftTestBed.resetTestingModule();

    expect(log).toEqual(['save', 'root']);
  });

  it('stops the effects of a state before the CraftTestBed root is told', () => {
    const runs: number[] = [];
    const source = craftSignal(0);
    CraftTestBed.runInCraftContext(() => {
      craftUse(
        state('watching', 0, function* () {
          effect(() => {
            runs.push(source());
          });
        }),
      );
      inject(DestroyRef).onDestroy(() => source.set(1));
    });

    CraftTestBed.resetTestingModule();

    expect(runs).toEqual([0]);
  });

  it('still ends with an ambient owner that is not above its injector', () => {
    const app = CraftInjector.create({ providers: [] });
    const view = CraftInjector.create({ providers: [], parent: app });
    onTestFinished(() => app.destroy());
    const tagged = runInCraftContext(view, () =>
      ɵcreateHostTaggedInjector(app, 'state:kept'),
    );

    view.destroy();

    expect(tagged.destroyed).toBe(true);
    expect(app.destroyed).toBe(false);
  });
});

describe('the work of creating a host-tagged injector', () => {
  it('registers nothing on the owner that destroys it anyway', () => {
    const app = CraftInjector.create({ providers: [] });
    const register = vi.spyOn(DestroyRef.prototype, 'onDestroy');
    onTestFinished(() => register.mockRestore());

    const tagged = runInCraftContext(app, () =>
      ɵcreateHostTaggedInjector(app, 'state:count'),
    );

    expect(register).not.toHaveBeenCalled();
    app.destroy();
    expect(tagged.destroyed).toBe(true);
  });

  it('declares its own providers once for every host', () => {
    const app = CraftInjector.create({ providers: [] });
    onTestFinished(() => app.destroy());
    const create = (name: string) =>
      runInCraftContext(app, () => ɵcreateHostTaggedInjector(app, name));
    // The first host prepares the declarations.
    create('state:warm');

    const declare = vi.spyOn(Map.prototype, 'set');
    onTestFinished(() => declare.mockRestore());
    const first = create('state:first');
    const second = create('state:second');
    const declared = declare.mock.calls.filter(([key]) => key === DestroyRef);

    expect(declared).toHaveLength(0);
    expect(first.get(ɵHOST_TAG_LIST)).toEqual(['state:first']);
    expect(second.get(ɵHOST_TAG_LIST)).toEqual(['state:second']);
    expect(runInCraftContext(first, () => ɵinjectHostName())).toBe(
      'state:first',
    );
    expect(runInCraftContext(second, () => ɵinjectHostName())).toBe(
      'state:second',
    );
  });

  it('keeps the providers of one host away from the next', () => {
    const app = CraftInjector.create({ providers: [] });
    onTestFinished(() => app.destroy());
    const Extra = new CraftToken<string>('Extra');

    const first = ɵcreateHostTaggedInjector(app, 'state:first', [
      { provide: Extra, useValue: 'extra' },
    ]);
    const second = ɵcreateHostTaggedInjector(first, 'method:second');
    const sibling = ɵcreateHostTaggedInjector(app, 'state:sibling');

    expect(first.get(Extra)).toBe('extra');
    expect(second.get(Extra)).toBe('extra');
    expect(second.get(ɵHOST_TAG_LIST)).toEqual([
      'state:first',
      'method:second',
    ]);
    expect(sibling.get(Extra, null)).toBeNull();
  });
});
