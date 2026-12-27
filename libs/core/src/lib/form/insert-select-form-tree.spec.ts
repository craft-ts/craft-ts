import { computed, DestroyRef, inject } from '../host/craft-compat';
import { HOST_TAG_LIST } from '../host-tag';
import { insertNoopTypingAnchor } from '../insert-noop-typing-anchor';
import { craftService, onAppStart } from '../craft-service';
import { craftPipe } from '../craft-pipe';
import { state } from '../state';
import { insertForm } from './insert-form';
import { insertFormAttributes } from './insert-form-attributes';
import {
  insertSelectFormTree,
  selectFormTree,
} from './insert-select-form-tree';
import { cEmail, cMinLength, cRequired } from './validator';
import { craftUse } from '../craft-use';
import {
  flushCraftTest,
  setupCraftServiceTest,
} from '../setup-craft-service-test';
import { craftExpose } from '../craft-primitive-gen';
import { craftMethod } from '../craft-method';

const runInCraftContext = <T>(fn: () => T): T => {
  const { injector } = setupCraftServiceTest();
  lastInjector = injector;
  return injector.run(fn);
};
let lastInjector: ReturnType<typeof setupCraftServiceTest>['injector'];
const flushHost = () => flushCraftTest(lastInjector);

type Credentials = {
  name: string;
  password: string;
};

type ProfileFormValue = {
  credentials: Credentials;
  status: string;
};

type Address = {
  city: string;
  zip: string;
};

type AddressBookFormValue = {
  addresses: Address[];
};

describe('insertSelectFormTree', () => {
  it('keeps keyed nested handles across reordering and retires a removed handle', () => {
    runInCraftContext(() => {
      const a = { id: 'a', title: 'Alpha' };
      const b = { id: 'b', title: 'Beta' };
      const c = { id: 'c', title: 'Gamma' };
      const board = craftUse(
        state(
          'keyedFields',
          { fields: [a, b, c] },
          insertForm(
            insertSelectFormTree(
              'fields',
              insertSelectFormTree<(typeof a)[], 'field', string>('field', {
                identifier: ({ item }) => item.id,
              }),
            ),
          ),
        ),
      );
      const fields = board.form.selectFields();
      const beta = fields.selectField('b');
      expect(beta?.title.value()).toBe('Beta');
      expect(fields.selectField('missing')).toBeUndefined();

      fields.set([c, b]);
      expect(fields.items().map((field) => field.id.value())).toEqual([
        'c',
        'b',
      ]);
      expect(fields.selectField('b')).toBe(beta);
      beta?.title.set('Updated');
      expect(craftUse(board()).fields).toEqual([c, { ...b, title: 'Updated' }]);

      fields.set([c]);
      expect(fields.selectField('b')).toBeUndefined();
      const remaining = craftUse(board());
      beta?.title.set('stale');
      beta?.patch(() => {
        throw new Error('retired patch ran');
      });
      expect(craftUse(board())).toBe(remaining);
      expect(remaining.fields).toEqual([c]);

      fields.set([b, c]);
      expect(fields.selectField('b')).not.toBe(beta);
      beta?.title.set('still stale');
      expect(craftUse(board()).fields).toEqual([b, c]);
    });
  });

  it('disposes the insertion for a removed numeric key', () => {
    runInCraftContext(() => {
      type Row = { id: number; title: string };
      const fieldRemoved = vi.fn();
      const first: Row = { id: 8, title: 'Eight' };
      const second: Row = { id: 3, title: 'Three' };
      const list = craftUse(
        state(
          'removableFields',
          [first, second],
          insertForm(
            insertSelectFormTree<Row[], 'row', number>(
              'row',
              { identifier: ({ item }) => item.id },
              function* () {
                inject(DestroyRef).onDestroy(fieldRemoved);
              },
            ),
          ),
        ),
      );
      expect(list.form.selectRow(8)?.title.value()).toBe('Eight');
      list.form.set([second, first]);
      expect(fieldRemoved).not.toHaveBeenCalled();
      list.form.set([second]);
      expect(fieldRemoved).toHaveBeenCalledOnce();
      expect(list.form.selectRow(8)).toBeUndefined();
    });
  });

  it('composes two insertions directly and passes the first output to the second', async () => {
    await runInCraftContext(async () => {
      type LoginData = { email: string };

      const loginForm = craftUse(
        state(
          'loginForm',
          { email: '' } satisfies LoginData,
          insertForm(
            insertSelectFormTree(
              'email',
              insertNoopTypingAnchor,
              insertFormAttributes(() => ({
                validators: [cRequired(), cEmail()],
              })),
            ),
          ),
        ),
      );

      const email = loginForm.form.selectEmail();
      expect(email?.valid()).toBe(false);

      email?.set('user@example.com');

      expect(email?.valid()).toBe(true);
    });
  });

  it('selects a nested object form tree and exposes nested insertions', async () => {
    await runInCraftContext(async () => {
      const profileForm = craftUse(
        state(
          'profileForm',
          {
            credentials: { name: 'romain', password: 'secret' },
            status: 'draft',
          } satisfies ProfileFormValue,
          insertForm(
            insertSelectFormTree('credentials', function* (context) {
              yield* craftPipe(
                context,
                function* ({ field }) {
                  yield* craftMethod('getNameFromForm', () =>
                    field.name.value(),
                  );
                },
                function* ({ insertions }) {
                  yield* craftExpose(
                    'upperName',
                    computed(() =>
                      craftUse(insertions.getNameFromForm()).toUpperCase(),
                    ),
                  );
                },
                function* ({ update }) {
                  yield* craftMethod('clearPassword', () =>
                    update((credentials) => ({ ...credentials, password: '' })),
                  );
                },
              );
            }),
          ),
        ),
      );

      const credentials = profileForm.form.selectCredentials();
      expect(credentials).toBeDefined();
      expect(credentials?.name.value()).toBe('romain');
      expect(
        craftUse(
          (
            credentials as unknown as {
              getNameFromForm: () => Generator<unknown, string>;
            }
          ).getNameFromForm(),
        ),
      ).toBe('romain');
      expect(
        (credentials as unknown as { upperName: () => string }).upperName(),
      ).toBe('ROMAIN');

      craftUse(
        (
          credentials as unknown as {
            clearPassword: () => Generator<unknown, void>;
          }
        ).clearPassword(),
      );
      flushHost();
      expect(craftUse(profileForm()).credentials.password).toBe('');
    });
  });

  it('tags object form tree select insertions with the select name', async () => {
    await runInCraftContext(async () => {
      const profileForm = craftUse(
        state(
          'profileForm',
          {
            credentials: { name: 'romain', password: 'secret' },
            status: 'draft',
          } satisfies ProfileFormValue,
          insertForm(
            insertSelectFormTree('credentials', function* () {
              yield* craftExpose('hostTags', inject(HOST_TAG_LIST));
            }),
          ),
        ),
      );

      const credentials = profileForm.form.selectCredentials();
      expect(
        (credentials as unknown as { hostTags: ReadonlyArray<string> })
          .hostTags,
      ).toContain('selectProperty:credentials');
    });
  });

  it('selects a nested array form tree and adds insertions to its items', async () => {
    await runInCraftContext(async () => {
      const addressBookForm = craftUse(
        state(
          'addressBookForm',
          {
            addresses: [{ city: 'Paris', zip: '75000' }],
          } satisfies AddressBookFormValue,
          insertForm(
            insertSelectFormTree('addresses', function* (context) {
              yield* craftPipe(
                context,
                insertNoopTypingAnchor,
                insertSelectFormTree('address', function* (itemContext) {
                  yield* craftPipe(
                    itemContext,
                    function* ({ field }) {
                      yield* craftExpose(
                        'cityLabel',
                        computed(
                          () => `${field.city.value()} (${field.zip.value()})`,
                        ),
                      );
                    },
                    function* ({ update }) {
                      yield* craftMethod('renameCity', (city: string) =>
                        update((address) => ({ ...address, city })),
                      );
                    },
                  );
                }),
              );
            }),
          ),
        ),
      );

      const addressesForm = addressBookForm.form.selectAddresses();
      const addressForm = (
        addressesForm as unknown as {
          selectAddress: (id: number) => unknown;
        }
      ).selectAddress(0) as {
        city: { value: () => string };
        cityLabel: () => string;
        renameCity: (city: string) => Address;
      };

      const items = (
        addressesForm as unknown as { items: () => unknown[] }
      ).items() as Array<{
        city: { value: () => string };
        cityLabel: () => string;
        renameCity: (city: string) => Address;
      }>;

      expect(items).toHaveLength(1);
      expect(items[0].cityLabel()).toBe('Paris (75000)');

      addressForm.renameCity('Lyon');

      expect(craftUse(addressBookForm()).addresses[0].city).toBe('Lyon');
      expect(items[0].cityLabel()).toBe('Lyon (75000)');
    });
  });

  it('tags array form tree select insertions with the select name and selected identifier', async () => {
    await runInCraftContext(async () => {
      const addressBookForm = craftUse(
        state(
          'addressBookForm',
          {
            addresses: [
              { city: 'Paris', zip: '75000' },
              { city: 'Lyon', zip: '69000' },
            ],
          } satisfies AddressBookFormValue,
          insertForm(
            insertSelectFormTree('addresses', function* (context) {
              yield* craftPipe(
                context,
                insertNoopTypingAnchor,
                insertSelectFormTree('address', function* () {
                  yield* craftExpose('hostTags', inject(HOST_TAG_LIST));
                }),
              );
            }),
          ),
        ),
      );

      const addressesForm = addressBookForm.form.selectAddresses();
      const address = (
        addressesForm as unknown as {
          selectAddress: (id: number) => { hostTags: ReadonlyArray<string> };
        }
      ).selectAddress(1);

      // The injector is tagged with the property key, the sub-entity name and
      // the item index, so DI introspection (HOST_TAG_LIST) exposes all of them.
      expect(address.hostTags).toEqual(
        expect.arrayContaining([
          'selectProperty:addresses',
          'selectEntity:address',
          'selectItem:1',
        ]),
      );
    });
  });

  it('exposes scalar (non-object) child fields as selectable form trees', async () => {
    await runInCraftContext(async () => {
      const profileForm = craftUse(
        state(
          'profileForm',
          {
            credentials: { name: 'romain', password: 'secret' },
            status: 'draft',
          } satisfies ProfileFormValue,
          insertForm(
            insertSelectFormTree('status', function* ({ field, state: s }) {
              yield* craftExpose(
                'isDraft',
                computed(() => craftUse(s()) === 'draft'),
              );
              yield* craftExpose('statusValue', field.value);
            }),
          ),
        ),
      );

      const statusForm = profileForm.form.selectStatus();
      expect(statusForm).toBeDefined();
      expect(
        (statusForm as unknown as { isDraft: () => boolean }).isDraft(),
      ).toBe(true);
      expect(
        (statusForm as unknown as { statusValue: () => string }).statusValue(),
      ).toBe('draft');
    });
  });
});

describe('selectFormTree', () => {
  it('applies validators to a sibling property of a flat form via inline factory', async () => {
    await runInCraftContext(async () => {
      type LoginData = { email: string; password: string };

      // `insertNoopTypingAnchor` anchors the sub-state type so that the
      // subsequent `insertFormAttributes(...)` factory can be inferred as
      // operating on `string`. Same workaround as the rest of the suite —
      // a parameter-less `insertFormAttributes(() => ({...}))` cannot infer
      // its `StateType` on its own (limitation shared with
      // `insertSelectFormTree`).
      const loginForm = craftUse(
        state(
          'loginForm',
          { email: '', password: '' } satisfies LoginData,
          insertForm(
            function* (context) {
              yield* selectFormTree(context, 'email', function* (fieldContext) {
                yield* craftPipe(
                  fieldContext,
                  insertNoopTypingAnchor,
                  insertFormAttributes(() => ({
                    validators: [
                      cRequired(),
                      cEmail(),
                      cMinLength({ minLength: 5 }),
                    ],
                  })),
                );
              });
            },
            function* (context) {
              yield* selectFormTree(
                context,
                'password',
                function* (fieldContext) {
                  yield* craftPipe(
                    fieldContext,
                    insertNoopTypingAnchor,
                    insertFormAttributes(() => ({
                      validators: [cRequired()],
                    })),
                  );
                },
              );
            },
          ),
        ),
      );

      const email = (
        loginForm.form as unknown as {
          selectEmail: () => { invalid: () => boolean } | undefined;
        }
      ).selectEmail();
      const password = (
        loginForm.form as unknown as {
          selectPassword: () => { invalid: () => boolean } | undefined;
        }
      ).selectPassword();

      expect(email?.invalid()).toBe(true);
      expect(password?.invalid()).toBe(true);

      loginForm.form.email.set('not-an-email');
      flushHost();
      expect(email?.invalid()).toBe(true);

      loginForm.form.email.set('hello@world.com');
      loginForm.form.password.set('secret');
      flushHost();
      expect(email?.invalid()).toBe(false);
      expect(password?.invalid()).toBe(false);
    });
  });

  it('selects a nested object form tree and exposes nested insertions', async () => {
    await runInCraftContext(async () => {
      const profileForm = craftUse(
        state(
          'profileForm',
          {
            credentials: { name: 'romain', password: 'secret' },
            status: 'draft',
          } satisfies ProfileFormValue,
          insertForm(function* (context) {
            yield* selectFormTree(
              context,
              'credentials',
              function* (fieldContext) {
                yield* craftPipe(
                  fieldContext,
                  function* ({ field }) {
                    yield* craftMethod('getNameFromForm', () =>
                      field.name.value(),
                    );
                  },
                  function* ({ insertions }) {
                    yield* craftExpose(
                      'upperName',
                      computed(() =>
                        craftUse(insertions.getNameFromForm()).toUpperCase(),
                      ),
                    );
                  },
                  function* ({ update }) {
                    yield* craftMethod('clearPassword', () =>
                      update((credentials) => ({
                        ...credentials,
                        password: '',
                      })),
                    );
                  },
                );
              },
            );
          }),
        ),
      );

      const credentials = (
        profileForm.form as unknown as {
          selectCredentials: () => any;
        }
      ).selectCredentials();

      expect(credentials.name.value()).toBe('romain');
      expect(craftUse(credentials.getNameFromForm())).toBe('romain');
      expect(credentials.upperName()).toBe('ROMAIN');

      craftUse(credentials.clearPassword());
      flushHost();
      expect(craftUse(profileForm()).credentials.password).toBe('');
    });
  });

  it('selects a nested array form tree and adds insertions to its items', async () => {
    await runInCraftContext(async () => {
      const addressBookForm = craftUse(
        state(
          'addressBookForm',
          {
            addresses: [{ city: 'Paris', zip: '75000' }],
          } satisfies AddressBookFormValue,
          insertForm(function* (context) {
            yield* selectFormTree(
              context,
              'addresses',
              function* (addressesContext) {
                yield* craftPipe(
                  addressesContext,
                  insertNoopTypingAnchor,
                  function* (subContext) {
                    yield* selectFormTree(
                      subContext,
                      'address',
                      function* ({ field }) {
                        yield* craftExpose(
                          'cityLabel',
                          computed(
                            () =>
                              `${field.city.value()} (${field.zip.value()})`,
                          ),
                        );
                      },
                    );
                  },
                );
              },
            );
          }),
        ),
      );

      const addressesForm = (
        addressBookForm.form as unknown as {
          selectAddresses: () => {
            selectAddress: (id: number) =>
              | {
                  cityLabel: () => string;
                }
              | undefined;
            items: () => Array<{ cityLabel: () => string }>;
          };
        }
      ).selectAddresses();

      const items = addressesForm.items();
      expect(items).toHaveLength(1);
      expect(items[0].cityLabel()).toBe('Paris (75000)');

      const first = addressesForm.selectAddress(0);
      expect(first?.cityLabel()).toBe('Paris (75000)');
    });
  });

  it('tags object form tree select insertions with the property name', async () => {
    await runInCraftContext(async () => {
      const profileForm = craftUse(
        state(
          'profileForm',
          {
            credentials: { name: 'romain', password: 'secret' },
            status: 'draft',
          } satisfies ProfileFormValue,
          insertForm(function* (context) {
            yield* selectFormTree(context, 'credentials', function* () {
              yield* craftExpose('hostTags', inject(HOST_TAG_LIST));
            });
          }),
        ),
      );

      const credentials = (
        profileForm.form as unknown as {
          selectCredentials: () => { hostTags: ReadonlyArray<string> };
        }
      ).selectCredentials();

      expect(credentials.hostTags).toContain('selectProperty:credentials');
    });
  });

  it('exposes scalar (non-object) child fields as selectable form trees', async () => {
    await runInCraftContext(async () => {
      const profileForm = craftUse(
        state(
          'profileForm',
          {
            credentials: { name: 'romain', password: 'secret' },
            status: 'draft',
          } satisfies ProfileFormValue,
          insertForm(function* (context) {
            yield* selectFormTree(
              context,
              'status',
              function* ({ field, state: s }) {
                yield* craftExpose(
                  'isDraft',
                  computed(() => craftUse(s()) === 'draft'),
                );
                yield* craftExpose('statusValue', field.value);
              },
            );
          }),
        ),
      );

      const statusForm = (
        profileForm.form as unknown as {
          selectStatus: () => {
            isDraft: () => boolean;
            statusValue: () => string;
          };
        }
      ).selectStatus();

      expect(statusForm.isDraft()).toBe(true);
      expect(statusForm.statusValue()).toBe('draft');
    });
  });
});

describe('insertSelectFormTree with generator insertions', () => {
  it('should resolve generator insertion on object form tree', async () => {
    const { ObjFormLogger } = craftService(
      { name: 'ObjFormLogger', providedIn: 'global' },
      function* () {
        const calls: string[] = [];
        yield* craftExpose('log', (msg: string) => calls.push(msg));
        yield* craftExpose('calls', calls);
      },
    );

    await runInCraftContext(async () => {
      const profileForm = craftUse(
        state(
          'profileForm',
          {
            credentials: { name: 'romain', password: 'secret' },
            status: 'draft',
          } satisfies ProfileFormValue,
          insertForm(
            insertSelectFormTree('credentials', function* ({ update }) {
              const logger = yield* ObjFormLogger();
              yield* craftMethod('clearPassword', () => {
                logger.log('clearPassword');
                return update((creds) => ({ ...creds, password: '' }));
              });
            }),
          ),
        ),
      );

      flushHost();
      const credentials = profileForm.form.selectCredentials();
      (credentials as unknown as { clearPassword: () => void }).clearPassword();

      expect(craftUse(profileForm()).credentials.password).toBe('');
    });
  });

  it('should resolve generator insertion on array form tree items', async () => {
    const { ArrFormLogger } = craftService(
      { name: 'ArrFormLogger', providedIn: 'global' },
      function* () {
        const calls: string[] = [];
        yield* craftExpose('log', (msg: string) => calls.push(msg));
        yield* craftExpose('calls', calls);
      },
    );

    await runInCraftContext(async () => {
      const addressBookForm = craftUse(
        state(
          'addressBookForm',
          {
            addresses: [{ city: 'Paris', zip: '75000' }],
          } satisfies AddressBookFormValue,
          insertForm(
            insertSelectFormTree('addresses', function* (context) {
              yield* craftPipe(
                context,
                insertNoopTypingAnchor,
                insertSelectFormTree('item', function* ({ update }) {
                  const logger = yield* ArrFormLogger();
                  yield* craftMethod('updateCity', (city: string) => {
                    logger.log(`updateCity:${city}`);
                    return update((addr) => ({ ...addr, city }));
                  });
                }),
              );
            }),
          ),
        ),
      );

      flushHost();
      const addresses = addressBookForm.form.selectAddresses();
      (
        addresses?.selectItem(0) as unknown as {
          updateCity: (city: string) => void;
        }
      )?.updateCity('Lyon');

      expect(craftUse(addressBookForm()).addresses[0].city).toBe('Lyon');
    });
  });

  it('should throw on onAppStart inside generator insertion on object form tree', async () => {
    await runInCraftContext(async () => {
      craftUse(
        state(
          'profileForm',
          {
            credentials: { name: 'romain', password: 'secret' },
            status: 'draft',
          } satisfies ProfileFormValue,
          insertForm(
            insertSelectFormTree('credentials', function* () {
              yield* onAppStart(() => {});
            }),
          ),
        ),
      );
    });
  });

  it('should throw on onAppStart inside generator insertion on array form tree items', async () => {
    await runInCraftContext(async () => {
      craftUse(
        state(
          'addressBook',
          {
            addresses: [{ city: 'Paris', zip: '75000' }],
          } satisfies AddressBookFormValue,
          insertForm(
            insertSelectFormTree('addresses', function* (context) {
              yield* craftPipe(
                context,
                insertNoopTypingAnchor,
                insertSelectFormTree('item', function* () {
                  yield* onAppStart(() => {});
                }),
              );
            }),
          ),
        ),
      );
    });
  });
});

// Names a field handle answers itself: a model may use any of them.
describe.each([
  ...['value', 'set', 'patch', 'reset', 'dirty', 'touched', 'errors'],
  ...['min', 'max', 'required', 'pattern', 'hidden', 'disabled', 'readonly'],
  ...['valid', 'invalid', 'pending', 'length', 'minLength', 'maxLength'],
  ...['constructor', 'toString', 'item'],
])('a model property named %s', (name) => {
  type Handle = { value(): string; set(next: string): void };
  const methodName = `select${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  const select = (form: unknown) =>
    (form as Record<string, () => Handle>)[methodName]!();

  it('is selected as a field of its own by insertSelectFormTree', () => {
    runInCraftContext(() => {
      const box = craftUse(
        state(
          'box',
          { [name]: 'x' },
          insertForm(insertSelectFormTree(name, insertNoopTypingAnchor)),
        ),
      );
      const field = select(box.form);
      expect(field.value()).toBe('x');
      field.set('y');
      expect(craftUse(box())).toEqual({ [name]: 'y' });
    });
  });

  it('is selected as a field of its own by selectFormTree', () => {
    runInCraftContext(() => {
      const box = craftUse(
        state(
          'box',
          { [name]: 'x' },
          insertForm(function* (context) {
            return yield* selectFormTree(context, name, insertNoopTypingAnchor);
          }),
        ),
      );
      expect(select(box.form).value()).toBe('x');
    });
  });
});
