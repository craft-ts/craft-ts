# Submitting a form

`insertFormSubmit` connects the form to a [mutation](/guide/state/mutations), so
submission gets its loading state, its failure state and — the point — a **typed
union of the exceptions submission can produce**, inferred from that mutation.

**Use it when** the form writes somewhere.
**Reshape the codes** with the `exceptions` pipeline when the server's vocabulary
isn't the one your UI should show.

```ts
const updateUserMutation = yield* mutation('updateUserMutation', {
  method: (data: ValidatedFormValue<UserForm>) => data,
  loader: function* ({ params: user }) {
    return yield* CraftHttpClient.patch(({ response }) => ({
      url: '/api/users',
      payload: user,
      success: response<User>(),
      exceptions: [
        function* ({ status }) {
          if (!(yield* status(409))) {
            return;
          }

          return craftException(
            { _tag: 'USER_EMAIL_ALREADY_EXISTS' },
            { message: 'This email is already used' },
          );
        },
      ],
    }));
  },
});

const userFormState = yield* state(
  'userFormState',
  { name: '', email: '' },
  insertForm(
    function* (form) {
      yield* selectFormTree(form, 'name', function* (name) {
        yield* formAttributes(name, { validators: [cRequired()] });
      });
      yield* selectFormTree(form, 'email', function* (email) {
        yield* formAttributes(email, { validators: [cRequired(), cEmail()] });
      });
    },
    insertFormSubmit(updateUserMutation, {
      success: () => {
        console.log('Form submitted successfully');
        return undefined;
      },
      exceptions: [
        ({ omit }) => omit(['USER_EMAIL_ALREADY_EXISTS']),
        function* ({ submitCraftResource }) {
          const failure = (yield* submitCraftResource.exceptions()).loader;

          if (failure?._tag !== 'USER_EMAIL_ALREADY_EXISTS') return undefined;

          return craftException(
            { _tag: 'EMAIL_NOT_AVAILABLE' },
            failure.payload,
          );
        },
      ],
    }),
  ),
);

// Submit the form
yield* userFormState.form.submit(); // Automatically triggers the mutation

// Submit exceptions are inferred from the mutation and the `exceptions` rules.
const submitErrors = yield* userFormState.form.submitExceptions();
const firstSubmitError = submitErrors[0]?._tag; // 'EMAIL_NOT_AVAILABLE'
```

## Double submission

While a submission is in flight, `submit()` is ignored (`concurrency: 'exhaust'`,
the default). Pass `{ concurrency: 'switch' }` to `insertFormSubmit` to start a
new mutation on every `submit()` instead.

## Submitting through a service mutation

When the mutation belongs to a service, pass its
[property shortcut](/guide/app/expose-api#single-property-shortcut) instead of
yielding the service just to read the member:

```ts
function* () {
  yield* state(
    'titleForm',
    '',
    insertForm(insertFormSubmit(TodoStore.add)),
  );
}
```

The shortcut resolves the same mutation instance `yield* TodoStore()` exposes,
and the submit exceptions are inferred from it as usual. The form carries the
service as a dependency of its own, so the service does not have to be yielded
first for the dependency graph and the test registers to see it.

- **Service with public inputs** — the bare shortcut is not callable without
  bindings (see [OmitInputs](/guide/app/expose-api#omitinputs)). Give them as
  you would anywhere else: `insertFormSubmit(Lists.add({ listId }))`.
- **Mutation by identifier** — works the same way, one resolution shared by
  every form: `insertForm({ identifier }, insertFormSubmit(Store.save))`.

::: warning What `success` is for
`success` runs inside the **derivation of the submit exception list**, and its
return value is appended to that list. Its purpose is to raise an exception the
server reported alongside a successful response — not to run side effects.
Resetting the form, navigating or showing a toast from there mutates state
inside a computation and re-runs whenever the exceptions recompute. Drive those
from your own code after `submit()`, or from the mutation itself.

The example above logs from `success` only to show where the hook fires.
:::

`insertFormSubmit` preserves mutation exceptions by default. Use `exceptions` as
an ordered pipeline when you want to refine the submit exceptions exposed by the
form:

```ts
insertFormSubmit(updateUserMutation, {
  exceptions: [
    // `omit` autocompletes the exception codes produced by `updateUserMutation`.
    ({ omit }) => omit(['USER_EMAIL_ALREADY_EXISTS']),

    // Returning a Craft exception appends it to the current submit exceptions.
    function* ({ submitCraftResource }) {
      const failure = (yield* submitCraftResource.exceptions()).loader;

      if (failure?._tag === 'USER_EMAIL_ALREADY_EXISTS') {
        return craftException(
          { _tag: 'EMAIL_NOT_AVAILABLE' },
          { message: 'This email is already used' },
        );
      }

      return undefined;
    },
  ],
});
```

Returning an array, like `omit(...)`, replaces the current submit exception list.
Returning a single `craftException(...)` adds it. The final inferred union is
available through:

```ts
const submitExceptions = yield* userFormState.form.submitExceptions();
const aggregatedSubmitExceptions = (yield* userFormState.form.exceptions())
  .submit;
```

`submitExceptions`, `hasSubmitExceptions` and `submitting` are yieldable
readers: read them with `yield*`, and give the member itself, uncalled, to a
binding (`disabled: userFormState.form.submitting`). See
[insertForm](/guide/forms/#insertform).

## See Also

- [Forms overview](/guide/forms/)
- [Form exceptions](/guide/forms/exceptions)
