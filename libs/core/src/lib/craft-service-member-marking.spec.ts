import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import { CraftInjector, runInCraftContext, signal } from './host/craft-compat';
import {
  abstract,
  craftService,
  SERVICE_RUNTIME_OVERRIDES,
  ɵcraftValueService,
} from './craft-service';
import type { ServiceRuntimeOverride } from './craft-service/service-api-types';
import { craftExpose } from './craft-primitive-gen';
import { craftUse } from './craft-use';
import { toValue } from './craft-service/service-inputs';
import { provideRegisterForRegistry } from './craft-register-for-runtime';
import { provideServiceYieldWrapper } from './craft-generator-runtime';
import { YIELDABLE_VALUE } from './yieldable';

function nameOf(value: unknown): unknown {
  return typeof value === 'function'
    ? Reflect.get(value, YIELDABLE_VALUE)
    : undefined;
}

/** A service whose members are signals nobody has named yet. */
function rawMembers() {
  const title = signal('title');
  const other = signal('other');
  return { title, other, increment: () => 1 };
}

// The overrides and providers of one test must not reach the next one.
afterEach(() => {
  CraftTestBed.resetTestingModule();
});

describe('reading a service member names every member', () => {
  it('names the member read and its siblings', () => {
    const members = rawMembers();
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => members,
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Page.title())).toBe('title');
      expect(nameOf(members.title)).toBe('title');
      expect(nameOf(members.other)).toBe('other');
    });
  });

  it('names every member through the inject helper shortcut', () => {
    const members = rawMembers();
    const { PAGE_META_DATA } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => members,
    );

    CraftTestBed.runInCraftContext(() => {
      PAGE_META_DATA.inject.title();
      expect(nameOf(members.other)).toBe('other');
    });
  });

  it('leaves an inherited member unnamed', () => {
    const inherited = signal('inherited');
    const members: { readonly inherited: typeof inherited } = Object.create({
      inherited,
    });
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => members,
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Page.inherited())).toBe(inherited);
      expect(nameOf(inherited)).toBeUndefined();
    });
  });

  it.each(['useValue', 'instantiate'] as const)(
    'names every member under a %s override',
    (kind) => {
      const members = rawMembers();
      const { Page } = ɵcraftValueService(
        { name: 'Page', providedIn: 'global' },
        () => (kind === 'instantiate' ? members : rawMembers()),
      );
      const overrides = new Map<string, ServiceRuntimeOverride>([
        ['Page', kind === 'useValue' ? { kind, value: members } : { kind }],
      ]);
      CraftTestBed.configureTestingModule({
        providers: [
          { provide: SERVICE_RUNTIME_OVERRIDES, useValue: overrides },
        ],
      });

      CraftTestBed.runInCraftContext(() => {
        expect(craftUse(Page.title())).toBe('title');
        expect(nameOf(members.title)).toBe('title');
        expect(nameOf(members.other)).toBe('other');
      });
    },
  );

  it('keeps the bindings of each call apart, for a function service', () => {
    const built: { value: unknown; other: unknown }[] = [];
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'function' },
      (inputs: { initial?: number }) => {
        const members = {
          value: signal(toValue(inputs.initial)),
          other: signal('other'),
        };
        built.push(members);
        return members;
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Page.value({ initial: 1 }))).toBe(1);
      expect(craftUse(Page.value({ initial: 2 }))).toBe(2);
      expect(craftUse(Page.OmitInputs.value())).toBeUndefined();
      expect(craftUse(Page.value({ initial: 3 }))).toBe(3);
      expect(craftUse(Page.OmitInputs.value())).toBeUndefined();
      expect(built.map(({ value }) => nameOf(value))).toEqual(
        Array(5).fill('value'),
      );
      expect(built.map(({ other }) => nameOf(other))).toEqual(
        Array(5).fill('other'),
      );
    });
  });

  it('names the members when the inputs are omitted', () => {
    let members: { value: unknown; other: unknown } | undefined;
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'function' },
      (inputs: { initial?: number }) => {
        const created = {
          value: signal(toValue(inputs.initial) ?? 7),
          other: signal('other'),
        };
        members = created;
        return created;
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Page.OmitInputs.value())).toBe(7);
      expect(nameOf(members?.value)).toBe('value');
      expect(nameOf(members?.other)).toBe('other');
    });
  });

  it('names the siblings of a method member it calls', () => {
    const members = rawMembers();
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => members,
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Page.increment())).toBe(1);
      expect(nameOf(members.title)).toBe('title');
    });
  });

  it('names the members on a deep path', () => {
    const owner = Object.assign(signal('owner'), { label: 'deep' });
    const other = signal('other');
    const members = { owner, group: { label: 'label' }, other };
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => members,
    );
    const { OwnerReader } = craftService(
      { name: 'OwnerReader', providedIn: 'global' },
      function* () {
        yield* Page.owner.label();
      },
    );
    const { GroupReader } = craftService(
      { name: 'GroupReader', providedIn: 'global' },
      function* () {
        yield* Page.group.label();
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(OwnerReader())).toEqual({ label: 'deep' });
      expect(craftUse(GroupReader())).toEqual({ label: 'label' });
      expect(nameOf(owner)).toBe('owner');
      expect(nameOf(other)).toBe('other');
    });
  });

  it('keeps the member name under a renaming craftExpose', () => {
    const members = rawMembers();
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => members,
    );
    const { Renaming } = craftService(
      { name: 'Renaming', providedIn: 'global' },
      function* () {
        yield* craftExpose('renamed', Page.title);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Renaming())).toEqual({ renamed: members.title });
      expect(nameOf(members.title)).toBe('title');
      expect(nameOf(members.other)).toBe('other');
    });
  });

  it('records each member read by a factory as its own exposure', () => {
    const { provideStore, Store } = craftService(
      { name: 'Store', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('title', signal('title'));
      },
    );
    const holder = (name: 'HolderA' | 'HolderB') =>
      craftService({ name, providedIn: 'toProvide' }, function* () {
        yield* Store.title();
      });
    const a = holder('HolderA');
    const b = holder('HolderB');
    CraftTestBed.configureTestingModule({
      providers: [provideStore(), a.provideHolderA(), b.provideHolderB()],
    });

    CraftTestBed.runInCraftContext(() => {
      for (const instance of [craftUse(a.HolderA()), craftUse(b.HolderB())]) {
        expect(Object.keys(instance)).toEqual(['title']);
        expect(nameOf(Reflect.get(instance, 'title'))).toBe('title');
      }
    });
  });

  it('walks the members of a craftService once, however often it is read', () => {
    const { Page } = craftService(
      { name: 'Page', providedIn: 'global' },
      function* () {
        yield* craftExpose('title', signal('title'));
        yield* craftExpose('other', signal('other'));
      },
    );
    const ownKeys = vi.spyOn(Reflect, 'ownKeys');
    onTestFinished(() => ownKeys.mockRestore());

    CraftTestBed.runInCraftContext(() => {
      craftUse(Page.title());
      craftUse(Page.title());
      craftUse(Page.other());
      const instance: object = craftUse(Page());
      expect(
        ownKeys.mock.calls.filter(([target]) => target === instance),
      ).toHaveLength(1);
    });
  });

  it('names the signals of each instance of a function craftService', () => {
    const built: unknown[] = [];
    const { Page } = craftService(
      { name: 'Page', providedIn: 'function' },
      function* () {
        const title = signal('title');
        built.push(title);
        yield* craftExpose('title', title);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      craftUse(Page.title());
      craftUse(Page.title());
      expect(built.map(nameOf)).toEqual(['title', 'title']);
    });
  });

  it('names the signals of the instance of each injector', () => {
    const built: unknown[] = [];
    const { Page, providePage } = craftService(
      { name: 'Page', providedIn: 'toProvide' },
      function* () {
        const title = signal('title');
        built.push(title);
        yield* craftExpose('title', title);
      },
    );

    for (let index = 0; index < 2; index += 1) {
      const injector = CraftInjector.create({ providers: [providePage()] });
      runInCraftContext(injector, () => craftUse(Page.title()));
      injector.destroy();
    }

    expect(built.map(nameOf)).toEqual(['title', 'title']);
  });

  it('names a member a value service adds or replaces after a first read', () => {
    const members: Record<'title' | 'other', unknown> & { added?: unknown } =
      rawMembers();
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => members,
    );

    CraftTestBed.runInCraftContext(() => {
      craftUse(Page.title());
      const replacement = signal('replacement');
      const added = signal('added');
      members.other = replacement;
      members.added = added;
      craftUse(Page.title());
      expect(nameOf(replacement)).toBe('other');
      expect(nameOf(added)).toBe('added');
    });
  });

  it('names members by their own key when read through an exposure selector', () => {
    const other = signal('other');
    const { Page } = craftService(
      { name: 'Page', providedIn: 'global' },
      function* () {
        yield* craftExpose('title', signal('title'));
        yield* craftExpose('other', other);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const view = craftUse(
        Page(undefined, ({ title }) => ({ renamed: title })),
      );
      expect(nameOf(view.renamed)).toBe('title');
      expect(nameOf(other)).toBe('other');
    });
  });

  it('leaves an instance reached by an abstract inject helper unnamed', () => {
    const shared = signal('shared');
    const contract = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<object>(),
    );
    const { provideImpl } = craftService(
      {
        name: 'Impl',
        providedIn: 'toProvide',
        requirement: contract.CounterRequirement,
      },
      function* () {
        yield* craftExpose('first', shared);
      },
    );
    const { Other } = ɵcraftValueService(
      { name: 'Other', providedIn: 'global' },
      () => ({ second: shared }),
    );
    CraftTestBed.configureTestingModule({ providers: [provideImpl()] });

    CraftTestBed.runInCraftContext(() => {
      // Not part of the abstract API type: only the runtime carries it.
      const metaData: unknown = Reflect.get(contract, 'COUNTER_META_DATA');
      const instance: unknown = Reflect.apply(
        Reflect.get(Object(metaData), 'inject'),
        undefined,
        [],
      );
      expect(Reflect.get(Object(instance), 'first')).toBe(shared);
      expect(nameOf(shared)).toBeUndefined();
      craftUse(Other.second());
      expect(nameOf(shared)).toBe('second');
    });
  });
});

/**
 * A sibling signal reached by another way than the service: it was named by
 * any earlier read of the service, so these expect it to carry its name.
 */
describe('a sibling signal observed outside the service', () => {
  it('is named when a method returns it', () => {
    const { Page } = craftService(
      { name: 'Page', providedIn: 'global' },
      function* () {
        const other = signal('other');
        yield* craftExpose('other', other);
        yield* craftExpose('getOther', () => other);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(nameOf(craftUse(Page.getOther()))).toBe('other');
    });
  });

  it('is named when another member holds it', () => {
    const other = signal('other');
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => ({ other, pair: { other } }),
    );

    CraftTestBed.runInCraftContext(() => {
      craftUse(Page.pair());
      expect(nameOf(other)).toBe('other');
    });
  });

  it('is named for a registerFor registry', () => {
    const seen: unknown[] = [];
    const { Page } = craftService(
      { name: 'Page', providedIn: 'global' },
      function* () {
        yield* craftExpose('title', signal('title'));
        yield* craftExpose('other', signal('other'));
      },
    );
    CraftTestBed.configureTestingModule({
      providers: [
        provideRegisterForRegistry({
          signalFor: () => signal(undefined),
          registerService: (_name, ref) => {
            seen.push(nameOf(Reflect.get(Object(ref), 'other')));
            return () => undefined;
          },
          registerTarget: () => () => undefined,
        }),
      ],
    });

    CraftTestBed.runInCraftContext(() => {
      craftUse(Page.title());
      expect(seen).toEqual(['other']);
    });
  });

  it('is named for a service yield wrapper', () => {
    const members = rawMembers();
    const seen: unknown[] = [];
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => members,
    );
    CraftTestBed.configureTestingModule({
      providers: [
        provideServiceYieldWrapper('test', function* (_context, next) {
          const instance = yield* next();
          seen.push(nameOf(Reflect.get(Object(instance), 'other')));
          return instance;
        }),
      ],
    });

    CraftTestBed.runInCraftContext(() => {
      craftUse(Page.title());
      expect(seen).toEqual(['other']);
    });
  });

  it('keeps the name of its first key when it has two', () => {
    const shared = signal(0);
    const { Page } = ɵcraftValueService(
      { name: 'Page', providedIn: 'global' },
      () => ({ first: shared, second: shared }),
    );

    CraftTestBed.runInCraftContext(() => {
      craftUse(Page.second());
      expect(nameOf(shared)).toBe('first');
    });
  });
});
