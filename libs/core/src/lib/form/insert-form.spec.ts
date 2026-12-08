import { computed, CraftInjector, inject, signal } from '../host/craft-compat';
import { CraftTestBed } from '../host/craft-test-bed';
import { craftException } from '../craft-exception';
import { craftLinkedSignal } from '../host/craft-linked-signal';
import { craftSignal } from '../host/craft-signal';
import { state } from '../state';
import { CraftField } from './craft-field';
import {
  insertForm,
  ValidatedFormValue,
  validatedFormValueSymbol,
} from './insert-form';
import { craftUse } from '../craft-use';
import type { YieldableReactiveValue } from '../reactive-read';
import { setupCraftServiceTest } from '../setup-craft-service-test';
import { craftExpose } from '../craft-primitive-gen';
import { craftMethod } from '../craft-method';

type LoginData = {
  name: string;
  password: string;
};

describe('insertForm', () => {
  it('creates a CraftFieldTree from a state and exposes insertions', () => {
    CraftTestBed.runInCraftContext(() => {
      const loginForm = craftUse(
        state(
          'loginForm',
          { name: '1', password: '' } satisfies LoginData,
          insertForm(function* ({ field, formIdentifier }) {
            expect(field).toBeDefined();
            expectTypeOf(formIdentifier).toEqualTypeOf<unknown>();
            yield* craftExpose('someInsertion', signal('test').asReadonly());
          }),
        ),
      );

      expect(loginForm.form).toBeDefined();
      expect(craftUse(loginForm.form.name.value())).toBe('1');
      expect(craftUse(loginForm.form.password.value())).toBe('');
      expect(craftUse(loginForm.form.someInsertion())).toBe('test');
    });
  });

  it('chained insertions can read previous outputs via context.insertions', () => {
    CraftTestBed.runInCraftContext(() => {
      const loginForm = craftUse(
        state(
          'loginForm',
          { name: 'romain', password: 'secret' },
          insertForm(
            function* ({ field }) {
              yield* craftMethod('getName', () => field.name.value());
            },
            function* ({ insertions }) {
              yield* craftMethod('upperName', () =>
                craftUse(insertions.getName()).toString().toUpperCase(),
              );
            },
          ),
        ),
      );

      expect(craftUse(loginForm.form.getName())).toBe('romain');
      expect(craftUse(loginForm.form.upperName())).toBe('ROMAIN');
    });
  });

  it('creates a parallel form tree from an array state', () => {
    CraftTestBed.runInCraftContext(() => {
      const usersForm = craftUse(
        state(
          'usersForm',
          [
            { id: 'a', name: 'Alpha' },
            { id: 'b', name: 'Beta' },
          ],
          insertForm({ identifier: ({ item }) => item.id }, function* () {
            yield* craftExpose('kind', 'parallel-test' as const);
          }),
        ),
      );

      const list = craftUse(usersForm.forms());
      expect(list.length).toBe(2);
      expect(list[0].name.value()).toBe('Alpha');
      expect(list[1].name.value()).toBe('Beta');

      const a = usersForm.select('a');
      expect(craftUse(a?.name.value())).toBe('Alpha');
      const c = usersForm.select('c');
      expect(c).toBeUndefined();
    });
  });

  it('stops watching an evicted parallel form item', () => {
    const { injector } = setupCraftServiceTest();
    const items = craftSignal([
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Beta' },
      { id: 'c', name: 'Gamma' },
    ]);
    const identifier = vi.fn(
      ({ item }: { item: { id: string; name: string } }) => item.id,
    );
    const usersForm = injector.run(() =>
      craftUse(state('usersForm', items, insertForm({ identifier }))),
    );

    const list = craftUse(usersForm.forms());
    expect(list.length).toBe(3);
    expect(list[0].name.value()).toBe('Alpha');
    expect(list[1].name.value()).toBe('Beta');
    expect(list[2].name.value()).toBe('Gamma');

    items.set([{ id: 'c', name: 'Gamma' }]);
    expect(craftUse(usersForm.forms()).length).toBe(1);
    expect(usersForm.select('a')).toBeUndefined();
    expect(usersForm.select('b')).toBeUndefined();

    identifier.mockClear();
    items.set([{ id: 'c', name: 'Delta' }]);
    expect(craftUse(usersForm.forms())[0].name.value()).toBe('Delta');
    const identifiedIds = identifier.mock.calls.map(([ctx]) => ctx.item.id);
    expect(identifiedIds).not.toContain('a');
    expect(identifiedIds).not.toContain('b');
    expect(identifiedIds.every((id) => id === 'c')).toBe(true);
  });

  it('stops field watches after a parallel form item is evicted', () => {
    const { injector } = setupCraftServiceTest();
    const items = craftSignal([
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Beta' },
      { id: 'c', name: 'Gamma' },
    ]);
    const fieldWatches = vi.fn((value: { id: string; name: string }) => value);
    const usersForm = injector.run(() =>
      craftUse(
        state(
          'usersForm',
          items,
          insertForm(
            { identifier: ({ item }) => item.id },
            function* ({ field }) {
              const linked = craftLinkedSignal({
                source: () => {
                  items();
                  return fieldWatches(field.value());
                },
                computation: (current) => current,
                injector: inject(CraftInjector),
              });
              linked();
            },
          ),
        ),
      ),
    );

    expect(craftUse(usersForm.forms()).length).toBe(3);

    items.set([{ id: 'c', name: 'Gamma' }]);
    expect(craftUse(usersForm.forms()).length).toBe(1);
    expect(usersForm.select('a')).toBeUndefined();
    expect(usersForm.select('b')).toBeUndefined();

    fieldWatches.mockClear();
    items.set([{ id: 'c', name: 'Delta' }]);
    expect(craftUse(usersForm.forms())[0].name.value()).toBe('Delta');
    expect(fieldWatches.mock.calls.map(([value]) => value?.id)).toEqual(['c']);
  });

  it('stops remaining parallel field watches when the form injector is destroyed', () => {
    const { injector } = setupCraftServiceTest();
    const items = craftSignal([
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Beta' },
      { id: 'c', name: 'Gamma' },
    ]);
    const fieldWatches = vi.fn((value: { id: string; name: string }) => value);
    const usersForm = injector.run(() =>
      craftUse(
        state(
          'usersForm',
          items,
          insertForm(
            { identifier: ({ item }) => item.id },
            function* ({ field }) {
              const linked = craftLinkedSignal({
                source: () => {
                  items();
                  return fieldWatches(field.value());
                },
                computation: (current) => current,
                injector: inject(CraftInjector),
              });
              linked();
            },
          ),
        ),
      ),
    );

    expect(craftUse(usersForm.forms()).length).toBe(3);

    injector.run(() => inject(CraftInjector).destroy());

    fieldWatches.mockClear();
    items.set([
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Beta' },
      { id: 'c', name: 'Delta' },
    ]);
    expect(fieldWatches).not.toHaveBeenCalled();
  });

  it('applies set/update/patch through the form tree', () => {
    CraftTestBed.runInCraftContext(() => {
      const userForm = craftUse(
        state('userForm', { name: 'a', count: 0 }, insertForm()),
      );

      userForm.form.name.set('b');
      expect(craftUse(userForm())).toEqual({ name: 'b', count: 0 });

      userForm.form.count.set(5);
      expect(craftUse(userForm())).toEqual({ name: 'b', count: 5 });

      userForm.form.patch(() => ({ name: 'c' }));
      expect(craftUse(userForm())).toEqual({ name: 'c', count: 5 });
    });
  });

  it('exposes hasAttemptedSubmit and submitting signals', () => {
    CraftTestBed.runInCraftContext(() => {
      const userForm = craftUse(
        state(
          'userForm',
          { name: 'a' },
          insertForm(function* ({ hasAttemptedSubmit, submitting }) {
            yield* craftExpose('attempted', hasAttemptedSubmit);
            yield* craftExpose('isSubmitting', submitting);
          }),
        ),
      );

      expectTypeOf(userForm.form.hasAttemptedSubmit).toMatchTypeOf<
        YieldableReactiveValue<boolean>
      >();
      expect(craftUse(userForm.form.hasAttemptedSubmit())).toBe(false);
      expect(craftUse(userForm.form.submitting())).toBe(false);
    });
  });

  it('field is a CraftField at the root', () => {
    CraftTestBed.runInCraftContext(() => {
      const userForm = craftUse(state('userForm', { name: 'a' }, insertForm()));

      expectTypeOf(userForm.form.value).toMatchTypeOf<
        YieldableReactiveValue<{ name: string }>
      >();
      expect(typeof (userForm.form as unknown as CraftField<unknown>).set).toBe(
        'function',
      );
    });
  });

  it('exposes validatedFormValue branded with the symbol when the form is valid', () => {
    CraftTestBed.runInCraftContext(() => {
      const loginForm = craftUse(
        state(
          'loginForm',
          { name: 'romain', password: 'secret' },
          insertForm(),
        ),
      );

      expect(craftUse(loginForm.form.validatedFormValue())).toEqual({
        name: 'romain',
        password: 'secret',
        [validatedFormValueSymbol]: true,
      });

      const loginForms = craftUse(
        state(
          'loginForms',
          [
            { name: '1', password: '' },
            { name: '2', password: '' },
          ],
          insertForm({ identifier: ({ index }) => index }),
        ),
      );

      const selected = loginForms.select(0);
      expect(
        selected ? craftUse(selected.validatedFormValue())?.name : undefined,
      ).toBe('1');
    });
  });

  it('exposes setSubmitting from the insertion factory context', () => {
    CraftTestBed.runInCraftContext(() => {
      const observedSubmitting: boolean[] = [];
      craftUse(
        state(
          'loginForm',
          { name: 'romain' },
          insertForm(function* ({ field, setSubmitting, submitting }) {
            expectTypeOf<typeof setSubmitting>().toEqualTypeOf<
              (submitting: boolean) => void
            >();
            observedSubmitting.push(submitting());
            setSubmitting(true);
            observedSubmitting.push(submitting());
            setSubmitting(false);
            observedSubmitting.push(submitting());
            expect(field.value().name).toBe('romain');
          }),
        ),
      );
      expect(observedSubmitting).toEqual([false, true, false]);
    });
  });

  it('keeps hasAttemptedSubmit sticky across setSubmitting toggles and clears it on reset', () => {
    CraftTestBed.runInCraftContext(() => {
      const loginForm = craftUse(
        state(
          'loginForm',
          { name: 'romain', password: 'secret' },
          insertForm(function* ({ setSubmitting, setAttemptedSubmit }) {
            yield* craftExpose('setSubmitting', setSubmitting);
            yield* craftExpose('setAttemptedSubmit', setAttemptedSubmit);
          }),
        ),
      );

      expectTypeOf(
        craftUse(loginForm.form.hasAttemptedSubmit()),
      ).toEqualTypeOf<boolean>();

      expect(craftUse(loginForm.form.submitting())).toBe(false);
      expect(craftUse(loginForm.form.hasAttemptedSubmit())).toBe(false);

      loginForm.form.setSubmitting(true);
      expect(craftUse(loginForm.form.submitting())).toBe(true);
      expect(craftUse(loginForm.form.hasAttemptedSubmit())).toBe(true);

      loginForm.form.setSubmitting(false);
      expect(craftUse(loginForm.form.submitting())).toBe(false);
      // hasAttemptedSubmit stays true until reset
      expect(craftUse(loginForm.form.hasAttemptedSubmit())).toBe(true);

      loginForm.form.reset();
      expect(craftUse(loginForm.form.hasAttemptedSubmit())).toBe(false);
    });
  });

  it('setAttemptedSubmit marks attempted without toggling submitting', () => {
    CraftTestBed.runInCraftContext(() => {
      const loginForm = craftUse(
        state(
          'loginForm',
          { name: 'romain', password: 'secret' },
          insertForm(function* ({ setAttemptedSubmit }) {
            yield* craftExpose('setAttemptedSubmit', setAttemptedSubmit);
          }),
        ),
      );

      expectTypeOf(loginForm.form.setAttemptedSubmit).toBeFunction();
      expect(craftUse(loginForm.form.submitting())).toBe(false);
      expect(craftUse(loginForm.form.hasAttemptedSubmit())).toBe(false);

      craftUse(loginForm.form.setAttemptedSubmit());

      expect(craftUse(loginForm.form.submitting())).toBe(false);
      expect(craftUse(loginForm.form.hasAttemptedSubmit())).toBe(true);
    });
  });

  it('exposes setSubmitting for each parallel form independently', () => {
    CraftTestBed.runInCraftContext(() => {
      const loginForms = craftUse(
        state(
          'loginForms',
          [
            { id: 1, name: 'a' },
            { id: 2, name: 'b' },
          ],
          insertForm(
            { identifier: ({ item: { id } }) => id },
            function* ({ setSubmitting, submitting }) {
              yield* craftExpose('setSubmitting', setSubmitting);
              yield* craftExpose('submitting', submitting);
            },
          ),
        ),
      );

      const f1 = loginForms.select(1)!;
      const f2 = loginForms.select(2)!;

      expect(craftUse(f1.submitting())).toBe(false);
      expect(craftUse(f2.submitting())).toBe(false);

      f1.setSubmitting(true);
      expect(craftUse(f1.submitting())).toBe(true);
      expect(craftUse(f2.submitting())).toBe(false);

      f1.setSubmitting(false);
    });
  });

  it('exposes the form tree externally for direct sub-field access (simple and parallel)', () => {
    CraftTestBed.runInCraftContext(() => {
      const myState = craftUse(
        state('myState', { id: 1, name: '1', password: '' }, insertForm()),
      );
      expect(myState.form.password).toBeDefined();
      expect(craftUse(myState.form.password.value())).toBe('');

      const forms = craftUse(
        state(
          'forms',
          [{ id: 1, name: '1', password: 'myPassword' }],
          insertForm({ identifier: ({ item }) => item.id }),
        ),
      );

      const selected = forms.select(1);
      expect(selected).toBeDefined();
      expect(craftUse(selected!.password.value())).toBe('myPassword');
    });
  });

  it('aggregates insertion-level has*Exceptions/*Exceptions into form.exceptions/hasExceptions', () => {
    CraftTestBed.runInCraftContext(() => {
      const submitException = craftException(
        { _tag: 'NAME_ALREADY_EXISTS' },
        { message: 'Name already exists' as const },
      );
      const validationException = craftException(
        { _tag: 'PASSWORD_TOO_SHORT' },
        { minLength: 8 as const },
      );
      const submitExceptions = signal<(typeof submitException)[]>([]);
      const validationExceptions = signal<(typeof validationException)[]>([]);

      const loginForm = craftUse(
        state(
          'loginForm',
          { name: 'romain', password: 'secret' },
          insertForm(function* () {
            yield* craftExpose(
              'hasSubmitExceptions',
              computed(() => submitExceptions().length > 0),
            );
            yield* craftExpose(
              'submitExceptions',
              submitExceptions.asReadonly(),
            );
            yield* craftExpose(
              'hasValidationExceptions',
              computed(() => validationExceptions().length > 0),
            );
            yield* craftExpose(
              'validationExceptions',
              validationExceptions.asReadonly(),
            );
            yield* craftMethod('clearSubmitExceptions', () =>
              submitExceptions.set([]),
            );
          }),
        ),
      );

      expectTypeOf(
        craftUse(loginForm.form.hasExceptions()),
      ).toEqualTypeOf<boolean>();

      expect(craftUse(loginForm.form.hasExceptions())).toBe(false);
      expect(craftUse(loginForm.form.exceptions())).toEqual({
        submit: [],
        validation: [],
      });

      submitExceptions.set([submitException]);
      expect(craftUse(loginForm.form.hasExceptions())).toBe(true);
      expect(craftUse(loginForm.form.exceptions())).toEqual({
        submit: [submitException],
        validation: [],
      });

      validationExceptions.set([validationException]);
      expect(craftUse(loginForm.form.hasExceptions())).toBe(true);
      expect(craftUse(loginForm.form.exceptions())).toEqual({
        submit: [submitException],
        validation: [validationException],
      });
    });
  });
});

describe('ValidatedFormValue type', () => {
  it('brands the form value to ensure validity at the type level', () => {
    type LoginData = { name: string; password: string };
    type Result = ValidatedFormValue<LoginData>;
    expectTypeOf<Result>().branded.toEqualTypeOf<
      (LoginData & { [validatedFormValueSymbol]: true }) | undefined
    >();
  });
});
