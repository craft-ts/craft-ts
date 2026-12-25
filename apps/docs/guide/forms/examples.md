# Complete form examples

Two forms end to end, assembling the pieces from the other pages: a flat creation
form with validation and submission, then a nested one.

**Read this after** [the overview](/guide/forms/) — these examples don't
introduce anything new, they show the parts fitting together.

## Creation form with validation

```ts
import {
  CraftHttpClient,
  cEmail,
  cMin,
  cRequired,
  insertForm,
  insertFormAttributes,
  insertFormSubmit,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  mutation,
  state,
  type ValidatedFormValue,
} from '@craft-ts/core';

interface User {
  name: string;
  email: string;
  age: number;
}

const createUserMutation = yield* mutation('createUserMutation', {
  method: (data: ValidatedFormValue<User>) => data,
  loader: function* ({ params: user }) {
    return yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/users',
      payload: user,
      success: response<User>(),
    }));
  },
});

const userFormState = yield* state(
  'userFormState',
  { name: '', email: '', age: 0 } satisfies User,
  insertForm(
    insertSelectFormTree(
      'name',
      insertNoopTypingAnchor,
      insertFormAttributes(() => ({
        validators: [cRequired()],
      })),
    ),
    insertSelectFormTree(
      'email',
      insertNoopTypingAnchor,
      insertFormAttributes(() => ({
        validators: [cRequired(), cEmail()],
      })),
    ),
    insertSelectFormTree(
      'age',
      insertNoopTypingAnchor,
      insertFormAttributes(() => ({
        validators: [cMin({ min: 18 })],
      })),
    ),
    insertFormSubmit(createUserMutation),
  ),
);
```

## Complex Nested Form

When a selected branch needs more than two insertions, compose them with
`craftPipe`. The common two-insertion case (`insertNoopTypingAnchor` followed by
`insertFormAttributes`) can be passed directly as the second argument.

```ts
import {
  craftPipe,
  cEmail,
  cPattern,
  cRequired,
  insertForm,
  insertFormAttributes,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
} from '@craft-ts/core';

interface Address {
  street: string;
  city: string;
  zipCode: string;
}

interface User {
  name: string;
  email: string;
  addresses: Address[];
}

const userFormState = yield* state(
  'userFormState',
  {
    name: '',
    email: '',
    addresses: [] as Address[],
  } satisfies User,
  insertForm(
    insertSelectFormTree(
      'name',
      insertNoopTypingAnchor,
      insertFormAttributes(() => ({
        validators: [cRequired()],
      })),
    ),
    insertSelectFormTree(
      'email',
      insertNoopTypingAnchor,
      insertFormAttributes(() => ({
        validators: [cRequired(), cEmail()],
      })),
    ),
    insertSelectFormTree('addresses', function* (context) {
      yield* craftPipe(
        context,
        insertNoopTypingAnchor,
        // the branch applied to each address
        insertSelectFormTree('address', function* (itemContext) {
          yield* craftPipe(
            itemContext,
            insertSelectFormTree(
              'street',
              insertNoopTypingAnchor,
              insertFormAttributes(() => ({
                validators: [cRequired()],
              })),
            ),
            insertSelectFormTree(
              'city',
              insertNoopTypingAnchor,
              insertFormAttributes(() => ({
                validators: [cRequired()],
              })),
            ),
            insertSelectFormTree(
              'zipCode',
              insertNoopTypingAnchor,
              insertFormAttributes(() => ({
                validators: [cRequired(), cPattern({ pattern: /^\d{5}$/ })],
              })),
            ),
          );
        }),
      );
    }),
  ),
);
```

The item branch above is not typed from outside: to read or bind one item in a
typed way, give the array an `identifier`, as in
[editable keyed rows](/guide/forms/nested#editable-keyed-rows).

## See Also

- [Forms overview](/guide/forms/)
- [Validators](/guide/forms/validation)
- [Nested forms](/guide/forms/nested)
