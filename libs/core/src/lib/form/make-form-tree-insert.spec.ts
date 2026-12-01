import {
  computed,
  inject,
} from '../host/craft-compat';
import { HOST_TAG_LIST } from '../host-tag';
import { craftPipe } from '../craft-pipe';
import { state } from '../state';
import { insertForm } from './insert-form';
import { insertSelectFormTree } from './insert-select-form-tree';
import { formTreeNeed, makeFormTreeInsert } from './make-form-tree-insert';
import { craftUse } from '../craft-use';
import { craftExpose } from '../craft-primitive-gen';
import {
  flushCraftTest,
  setupCraftServiceTest,
} from '../setup-craft-service-test';


const runInInjectionContext = <T>(fn: () => T): T => {
  const { injector } = setupCraftServiceTest();
  lastInjector = injector;
  return injector.run(fn);
};
let lastInjector: ReturnType<typeof setupCraftServiceTest>['injector'];
const flushHost = () => flushCraftTest(lastInjector);

type UserShape = {
  user: { name: string; age: number };
};

describe('makeFormTreeInsert', () => {
  it('inlines the captured insertions onto the parent form', async () => {
    await runInInjectionContext(async () => {
      const { insertUserFormTree } = makeFormTreeInsert(
        'UserForm',
        formTreeNeed<UserShape>(),
        insertSelectFormTree('user', function* ({ field }) {
          yield* craftExpose(
            'upperName',
            computed(() => field.name.value().toUpperCase()),
          );
        }),
      );

      const parent = craftUse(
        state(
          'parent',
          { user: { name: 'romain', age: 30 }, orderId: 'abc' },
          insertForm(insertUserFormTree()),
        ),
      );

      const userForm = (
        parent.form as unknown as {
          selectUser: () => {
            name: { value: () => string; set: (v: string) => void };
            upperName: () => string;
          };
        }
      ).selectUser();

      expect(userForm.name.value()).toBe('romain');
      expect(userForm.upperName()).toBe('ROMAIN');

      userForm.name.set('alice');
      flushHost();
      expect(craftUse(parent()).user.name).toBe('alice');
      expect(userForm.upperName()).toBe('ALICE');
    });
  });

  it('tags the inlined insertions with the host name', async () => {
    await runInInjectionContext(async () => {
      const { insertUserFormTree } = makeFormTreeInsert(
        'UserForm',
        formTreeNeed<UserShape>(),
        function* () {
          yield* craftExpose('hostTags', inject(HOST_TAG_LIST));
        },
      );

      const parent = craftUse(
        state(
          'parent',
          { user: { name: 'romain', age: 30 } },
          insertForm(insertUserFormTree()),
        ),
      );

      const tags = (parent.form as unknown as { hostTags: readonly string[] })
        .hostTags;
      expect(tags).toContain('formTree:UserForm');
      // The form-level injector is also tagged with 'form'.
      expect(tags).toContain('form');
    });
  });

  it('accumulates raw outputs across nested insertions', async () => {
    await runInInjectionContext(async () => {
      const { insertUserFormTree } = makeFormTreeInsert(
        'UserForm',
        formTreeNeed<UserShape>(),
        function* (context) {
          yield* craftPipe(
            context,
            function* () {
              yield* craftExpose('greeting', 'hello');
            },
            function* ({ insertions }) {
              yield* craftExpose(
                'greetedName',
                computed(
                  () =>
                    `${(insertions as { greeting: string }).greeting} world`,
                ),
              );
            },
          );
        },
      );

      const parent = craftUse(
        state(
          'parent',
          { user: { name: 'romain', age: 30 } },
          insertForm(insertUserFormTree()),
        ),
      );

      expect((parent.form as unknown as { greeting: string }).greeting).toBe(
        'hello',
      );
      expect(
        craftUse(
          (parent.form as unknown as { greetedName: () => string })
            .greetedName(),
        ),
      ).toBe('hello world');
    });
  });

  it("rejects a parent whose state doesn't satisfy the needed shape", async () => {
    await runInInjectionContext(async () => {
      const { insertUserFormTree } = makeFormTreeInsert(
        'UserForm',
        formTreeNeed<UserShape>(),
        insertSelectFormTree('user', function* () {}),
      );

      craftUse(
        state(
          'order',
          { orderId: 'abc' as const },
          // @ts-expect-error parent state has no `user` field, so it does
          //  not satisfy `formTreeNeed<UserShape>()`.
          insertForm(insertUserFormTree()),
        ),
      );
    });
  });

  it('exposes a typed sentinel under `${HostName}Tree`', async () => {
    const { UserFormTree } = makeFormTreeInsert(
      'UserForm',
      formTreeNeed<UserShape>(),
      insertSelectFormTree('user', function* () {
        yield* craftExpose('marker', 1 as const);
      }),
    );

    // Runtime value is undefined (sentinel only used for `typeof UserFormTree`).
    expect(UserFormTree).toBeUndefined();
    type _UserFormTreeType = typeof UserFormTree;
  });
});
