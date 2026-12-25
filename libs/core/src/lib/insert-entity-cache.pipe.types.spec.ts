// @vitest-environment jsdom
// `craftPipe` must accept `insertEntityCache` wherever `insertQueryPipe` does.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftEntityCache } from './craft-entity-cache';
import { craftPipe } from './craft-pipe';
import { craftExpose } from './craft-primitive-gen';
import { craftService } from './craft-service';
import type { CraftSettledSourcesOf } from './craft-settled';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { insertEntityCache } from './insert-entity-cache';
import { insertQueryPipe } from './insert-typed-pipes';
import { query } from './query';

type User = { readonly id: number; readonly name: string };
const loadUsers = async (): Promise<readonly User[]> => [{ id: 1, name: 'a' }];
const loadUser = async (): Promise<User> => ({ id: 1, name: 'a' });

const { UsersCache } = craftService(
  { name: 'UsersCache', providedIn: 'global' },
  function* () {
    yield* craftEntityCache('entityCache', { id: (user: User) => user.id });
  },
);

export const { Probe } = craftService(
  { name: 'Probe', providedIn: 'global' },
  function* () {
    yield* query(
      'list',
      { params: () => true, loader: loadUsers },
      function* (context) {
        yield* craftPipe(
          context,
          insertEntityCache(UsersCache, { entities: (users) => users }),
          function* () {
            yield* craftExpose('after', 1);
          },
        );
      },
    );
    yield* query(
      'detail',
      { params: () => 1, loader: loadUser },
      function* (context) {
        yield* craftPipe(
          context,
          insertEntityCache(UsersCache, { entity: ({ params }) => params }),
          function* () {
            yield* craftExpose('after', 1);
          },
        );
      },
    );
    yield* query(
      'detailPiped',
      { params: () => 1, loader: loadUser },
      insertQueryPipe(
        insertEntityCache(UsersCache, { entity: ({ params }) => params }),
        function* () {
          yield* craftExpose('after', 1);
        },
      ),
    );
    yield* query(
      'detailDirect',
      { params: () => 1, loader: loadUser },
      insertEntityCache(UsersCache, { entity: ({ params }) => params }),
    );
    yield* query(
      'detailById',
      { params: () => 1, identifier: (id) => String(id), loader: loadUser },
      function* (context) {
        yield* craftPipe(
          context,
          insertEntityCache(UsersCache, { entity: ({ params }) => params }),
          function* () {
            yield* craftExpose('after', 1);
          },
        );
      },
    );
  },
);

describe('insertEntityCache inside craftPipe', () => {
  it('exposes the entity as inside insertQueryPipe', async () => {
    const { detail, detailPiped, detailDirect } =
      CraftTestBed.runInCraftContext(() => craftUse(Probe()));
    await new Promise((resolve) => setTimeout(resolve));

    expect(craftUse(detail.entity())).toEqual({ id: 1, name: 'a' });
    expect(craftUse(detailPiped.entity())).toEqual({ id: 1, name: 'a' });
    expectTypeOf(craftUse(detail.entity())).toEqualTypeOf<User | undefined>();
    // A pipe does not know the name of the query; the direct form does.
    expectTypeOf<
      CraftSettledSourcesOf<typeof detail.entity>
    >().toEqualTypeOf<never>();
    expectTypeOf<
      CraftSettledSourcesOf<typeof detailPiped.entity>
    >().toEqualTypeOf<never>();
    expectTypeOf<
      CraftSettledSourcesOf<typeof detailDirect.entity>
    >().toEqualTypeOf<'detailDirect'>();
  });
});
