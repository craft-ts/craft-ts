// @vitest-environment jsdom
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';
import { asyncProcess } from './async-process';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { provideCraftRouter } from './craft-router';
import { craftExpose } from './craft-primitive-gen';
import { craftService } from './craft-service';
import { craftUnique } from './craft-unique';
import { craftUse } from './craft-use';
import {
  insertByIdentifierQuery,
  insertQueryPipe,
  insertStatePipe,
} from './insert-typed-pipes';
import { insertQueryCache } from './insert-query-cache';
import { mutation } from './mutation';
import { query } from './query';
import { queryParams } from './query-params';
import type { CraftResourceMethodStream } from './resource-method-stream';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';
import { CraftTestBed } from './host/craft-test-bed';

/**
 * A state and `queryParams` are functions, read through a proxy by the service
 * shortcut: these names never reach the member an application declares, so the
 * types refuse them where they are declared.
 */
const stateNames = [
  'apply',
  'bind',
  'toString',
  'then',
  '__proto__',
  'exceptions',
  'hasException',
  'hasSchema',
] as const;

describe.each(stateNames)('a state member named `%s`', (member) => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it('is not the method a service reader reaches', () => {
    let runs = 0;
    const name: string = member;
    const { Filter } = craftService(
      { name: 'Filter', providedIn: 'global' },
      function* () {
        yield* state('level', 0, function* () {
          // A computed name is a `string`: nothing to refuse.
          yield* craftMethod(name, () => {
            runs++;
          });
        });
      },
    );
    const { injector } = setupCraftServiceTest();
    injector.run(() => {
      craftUse(Filter.level());
      try {
        const level = Filter.level as unknown as Record<string, () => unknown>;
        level[member]();
      } catch {
        // `then` reads as absent.
      }
    });
    expect(runs).toBe(0);
  });
});

describe.each(stateNames.filter((name) => name !== 'hasSchema'))(
  'a queryParams member named `%s`',
  (member) => {
    afterEach(() => CraftTestBed.resetTestingModule());

    it('is not the method a service reader reaches', () => {
      let runs = 0;
      const name: string = member;
      const { Filter } = craftService(
        { name: 'Filter', providedIn: 'global' },
        function* () {
          yield* queryParams('params', { state: {} }, function* () {
            yield* craftMethod(name, () => {
              runs++;
            });
          });
        },
      );
      CraftTestBed.configureTestingModule({
        providers: [provideCraftRouter([])],
      });
      CraftTestBed.runInCraftContext(() => {
        try {
          const params = (Filter as unknown as Record<'params', unknown>)
            .params as Record<string, () => unknown>;
          craftUse(params[member]() as never);
        } catch {
          // `then` and `__proto__` read as absent.
        }
      });
      expect(runs).toBe(0);
    });
  },
);

const resourceNames = [
  'apply',
  'bind',
  'toString',
  'then',
  '__proto__',
] as const;
/** The names `state` also refuses, which a resource leaves to the application. */
const resourceFreeNames = [
  'exceptions',
  'hasException',
  'hasSchema',
  'applyLevel',
] as const;

/** Calls, through the service, the method an insertion named `member`. */
function runsThroughService(
  kind: 'query' | 'mutation' | 'asyncProcess',
  member: string,
) {
  let runs = 0;
  const insertion = function* () {
    yield* craftMethod(member, () => {
      runs++;
    });
  };
  const { Level } = craftService(
    { name: 'Level', providedIn: 'global' },
    function* () {
      const loader = async () => 1;
      const method = (value: number) => value;
      if (kind === 'query') {
        yield* query('level', { params: () => 1, loader }, insertion);
      } else if (kind === 'mutation') {
        yield* mutation('level', { method, loader }, insertion);
      } else {
        yield* asyncProcess('level', { method, loader }, insertion);
      }
    },
  );
  const { injector } = setupCraftServiceTest();
  injector.run(() => {
    try {
      const level = (Level as unknown as Record<'level', unknown>)
        .level as Record<string, () => unknown>;
      craftUse(level[member]() as never);
    } catch {
      // `then` reads as absent.
    }
  });
  return runs;
}

describe.each(['query', 'mutation', 'asyncProcess'] as const)(
  'a member of a %s',
  (kind) => {
    afterEach(() => CraftTestBed.resetTestingModule());

    it.each(resourceNames)('is not reached when named `%s`', (member) => {
      expect(runsThroughService(kind, member)).toBe(0);
    });

    it.each(resourceFreeNames)('is reached when named `%s`', (member) => {
      expect(runsThroughService(kind, member)).toBe(1);
    });
  },
);

describe('a per-identifier member named like a reserved one', () => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it.each(resourceNames)(
    'is read on the selected resource when named `%s`, `__proto__` apart',
    (member) => {
      let runs = 0;
      const name: string = member;
      const { Level } = craftService(
        { name: 'Level', providedIn: 'global' },
        function* () {
          yield* query(
            'level',
            {
              params: () => '1',
              identifier: (id: string) => id,
              loader: async () => 1,
            },
            insertByIdentifierQuery(function* () {
              yield* craftMethod(name, () => {
                runs++;
              });
            }),
          );
        },
      );
      const { injector } = setupCraftServiceTest();
      injector.run(() => {
        const level = (Level as unknown as Record<'level', unknown>).level as {
          selectOrCreate(id: string): Record<string, () => unknown>;
        };
        const selected = craftUse(level.selectOrCreate('1') as never) as Record<
          string,
          () => unknown
        >;
        try {
          craftUse(selected[member]() as never);
        } catch {
          // reported by the count below.
        }
      });
      // An object cannot hold an own `__proto__` method assigned by name.
      expect(runs).toBe(member === '__proto__' ? 0 : 1);
    },
  );
});

describe('a resource member name the types refuse', () => {
  it('is refused by every query, mutation and asyncProcess signature', () => {
    const method = (value: number) => value;
    const loader = async () => 1;
    const apply = function* () {
      yield* craftMethod('apply', () => undefined);
    };
    const _declarations = () => {
      // @ts-expect-error rename the member 'apply'
      query('a', { params: () => 1, loader }, apply);
      // @ts-expect-error rename the member 'apply'
      query('b', { method, loader }, apply);
      const stream = null! as CraftResourceMethodStream<number, never>;
      // @ts-expect-error rename the member 'apply'
      query('c', { method: stream, loader }, apply);
      // @ts-expect-error rename the member 'apply'
      mutation('e', { method, loader }, apply);
      // @ts-expect-error rename the member 'apply'
      asyncProcess('f', { method, loader }, apply);
    };
    const _composed = () =>
      query(
        // @ts-expect-error rename the member 'then'
        'g',
        { params: () => 1, loader },
        insertQueryPipe(
          function* () {
            yield* craftMethod('applyLevel', () => undefined);
          },
          function* () {
            yield* craftMethod('then', () => undefined);
          },
        ),
      );
    const _besideAny = () =>
      mutation(
        'h',
        { method, loader },
        // @ts-expect-error rename the member 'bind'
        function* () {
          yield* craftExpose('anything', null as any);
          yield* craftMethod('bind', () => undefined);
        },
      );
    // A reusable insertion still generic here: part of its yields is unresolved.
    const _reusable = <const StaleTime extends number | undefined>(
      staleTime: StaleTime,
    ) =>
      query(
        'k',
        { params: () => 1, loader },
        insertQueryCache(craftUnique({ storeName: 'store', key: 'k' }), {
          staleTime,
        }),
      );
    const _accepted = (name: string) => {
      query(
        'd',
        { params: () => '1', identifier: (id) => id, loader },
        insertByIdentifierQuery(apply),
      );
      query('i', { params: () => 1, loader }, function* () {
        yield* craftMethod(name, () => undefined);
        yield* craftExpose('anything', null as any);
      });
      mutation('j', { method, loader }, function* () {
        yield* craftMethod('exceptions', () => undefined);
        yield* craftMethod('hasException', () => undefined);
        yield* craftMethod('hasSchema', () => undefined);
      });
    };
    expect([
      _declarations,
      _composed,
      _besideAny,
      _reusable,
      _accepted,
    ]).toHaveLength(5);
  });
});

describe('a member name the types refuse', () => {
  it('is refused where a state or queryParams declares it', () => {
    const _declarations = () => {
      state('a', 0, function* () {
        // nothing
      });
      state(
        'b',
        0,
        // @ts-expect-error rename the member 'apply'
        function* () {
          yield* craftMethod('apply', () => undefined);
        },
      );
      state(
        'c',
        0,
        // @ts-expect-error rename the member 'bind'
        function* () {
          yield* craftComputed('bind', () => 1);
        },
      );
      state(
        'd',
        0,
        // @ts-expect-error rename the member 'toString'
        function* () {
          yield* craftExpose('toString', 1);
        },
      );
      state(
        'e',
        0,
        // @ts-expect-error rename the member 'then'
        function* () {
          yield* state('then', 1);
        },
      );
      state(
        'f',
        0,
        // @ts-expect-error rename the member '__proto__'
        function* () {
          yield* craftMethod('__proto__', () => undefined);
        },
      );
      state(
        'g',
        0,
        // @ts-expect-error rename the member 'exceptions'
        function* () {
          yield* craftComputed('exceptions', () => 1);
        },
      );
      state(
        'h',
        0,
        // @ts-expect-error rename the member 'hasException'
        function* () {
          yield* craftComputed('hasException', () => 1);
        },
      );
      state(
        'i',
        0,
        // @ts-expect-error rename the member 'hasSchema'
        function* () {
          yield* craftComputed('hasSchema', () => 1);
        },
      );
      queryParams(
        'j',
        { state: {} },
        // @ts-expect-error rename the member 'exceptions'
        function* () {
          yield* craftMethod('exceptions', () => undefined);
        },
      );
    };
    const _composed = () =>
      state(
        'm',
        0,
        // @ts-expect-error rename the member 'then'
        insertStatePipe(
          function* () {
            yield* craftMethod('applyLevel', () => undefined);
          },
          function* () {
            yield* craftMethod('then', () => undefined);
          },
        ),
      );
    const _accepted = () => {
      state('k', 0, function* () {
        yield* craftMethod('applyLevel', () => undefined);
        yield* craftMethod('call', () => undefined);
      });
      // `queryParams` sets no `hasSchema` of its own.
      queryParams('l', { state: {} }, function* () {
        yield* craftMethod('hasSchema', () => undefined);
      });
    };
    expect([_declarations, _composed, _accepted]).toHaveLength(3);
  });
});

describe('a generic helper around a primitive', () => {
  it('compiles with a generic insertion, member name and primitive name', () => {
    const loader = async () => 1;
    const method = (value: number) => value;
    const config = { params: () => 1, loader };
    const more = function* () {
      yield* craftMethod('more', () => 1);
    };
    type Insertion<Yielded> = (
      context: any,
    ) => Generator<Yielded, void, unknown>;

    const _insertion = <Yielded, const Name extends string>(
      name: Name,
      insertion: Insertion<Yielded>,
    ) => {
      query('q', config, insertion);
      query(name, { method, loader }, insertion);
      mutation('m', { method, loader }, insertion);
      mutation(name, { method, loader }, insertion);
      asyncProcess('a', { method, loader }, insertion);
      asyncProcess(name, { method, loader }, insertion);
      state('s', 1, insertion);
      state(name, 1, insertion);
      queryParams('p', { state: {} }, insertion);
      queryParams(name, { state: {} }, insertion);
    };
    const _memberName = <
      const Member extends string,
      const Name extends string,
    >(
      member: Member,
      name: Name,
    ) => {
      const insertion = function* () {
        yield* craftMethod(member, () => 1);
      };
      query('q', config, insertion);
      query(name, config, insertion);
      mutation('m', { method, loader }, insertion);
      mutation(name, { method, loader }, insertion);
      asyncProcess('a', { method, loader }, insertion);
      asyncProcess(name, { method, loader }, insertion);
      state('s', 1, insertion);
      state(name, 1, insertion);
      queryParams('p', { state: {} }, insertion);
      queryParams(name, { state: {} }, insertion);
    };
    // Names built from a type parameter, and a generic insertion composed with
    // members of the helper.
    const _built = <Yielded, const Member extends string, Value>(
      insertion: Insertion<Yielded>,
      member: Member,
      value: Value,
    ) => {
      const built = function* () {
        yield* craftMethod(`${member}Loading`, () => 1);
        yield* craftComputed(member, () => 1);
        yield* craftExpose(`${member}Value`, value);
      };
      const composed = function* (context: any) {
        yield* insertion(context);
        yield* craftMethod('extra', () => 1);
      };
      query('q', config, built);
      query('q', config, composed);
      query('q', config, insertQueryPipe(insertion, built));
      mutation('m', { method, loader }, built);
      mutation('m', { method, loader }, composed);
      asyncProcess('a', { method, loader }, built);
      asyncProcess('a', { method, loader }, composed);
      state('s', value, built);
      state('s', value, composed);
      state('s', 1, insertStatePipe(insertion, built));
      queryParams('p', { state: {} }, built);
      queryParams('p', { state: {} }, composed);
    };
    const _typedMembers = () => {
      const wrapQuery = <Yielded>(insertion: Insertion<Yielded>) =>
        query('q', config, insertion);
      const wrapMember = <const Member extends string>(member: Member) =>
        state('s', 1, function* () {
          yield* craftMethod(member, () => 1);
        });
      const fromInsertion = craftUse(wrapQuery(more));
      const fromName = craftUse(wrapMember('more'));
      expectTypeOf(fromInsertion.more).toBeFunction();
      expectTypeOf(fromInsertion.more).not.toBeAny();
      expectTypeOf(fromName.more).toBeFunction();
      expectTypeOf(fromName.more).not.toBeAny();
      expectTypeOf(fromName).not.toHaveProperty('nope');
    };
    const _union = (member: 'then' | 'more') =>
      mutation(
        'm',
        { method, loader },
        // @ts-expect-error rename the member 'then'
        function* () {
          yield* craftMethod(member, () => 1);
        },
      );
    expect([
      _insertion,
      _memberName,
      _built,
      _typedMembers,
      _union,
    ]).toHaveLength(5);
  });
});
