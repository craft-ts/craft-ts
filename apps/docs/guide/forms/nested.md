# Nested forms

`insertSelectFormTree` targets a branch of the form, and `insertSubFormField`
declares a sub-form inside it — for state that is not flat.

**Use them when** the state has nested objects or arrays of objects.
**Not when** the form is one level deep — attach
[`insertFormAttributes`](/guide/forms/) directly.

## insertSelectFormTree

Selects and composes nested sub-forms.

```ts
import {
  cRequired,
  insertForm,
  insertFormAttributes,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
} from '@craft-ts/core';

interface ProductForm {
  name: string;
  variants: Array<{
    id: string;
    color: string;
    stock: number;
  }>;
}

const productFormState = yield* state(
  'productFormState',
  { name: '', variants: [] as ProductForm['variants'] },
  insertForm(
    insertSelectFormTree(
      'name',
      insertNoopTypingAnchor,
      insertFormAttributes(() => ({ validators: [cRequired()] })),
    ),
    insertSelectFormTree(
      'variants',
      insertSelectFormTree<ProductForm['variants'], 'variant', string>(
        'variant',
        { identifier: ({ item }) => item.id },
      ),
    ),
  ),
);

// Access sub-forms
const form = productFormState.form;
const variants = form.selectVariants();
const variant = variants.selectVariant('a');
const allVariants = variants.items();
```

Selection is lazy: calling `selectVariants()`, `selectVariant(...)`, `items()`, or an object
selector such as `selectEmail()` materializes the selected branch and registers
its insertions. Pass that selected field to DOM bindings; accessing the raw
field tree alone does not run the branch insertions.

When an object branch has a group validator but no matching DOM control,
materialize it in the component logic and return the selected group from the
factory instead:

```ts
const credentials = registration.form.selectCredentials();
return { registration, credentials };
```

Its typed validation cases then belong to the component contract without
requiring `CraftFieldDirective(credentials)`. Bind the leaf controls and handle
the group path on an enclosing `fieldErrorNode`. See
[Form exception handling](/guide/forms/exceptions#case-4-handle-a-group-or-cross-field-validator).

## insertSubFormField

Exposes a derived sub-form from a parent value through a lens. This is useful when the form field is not stored as a nested object in the state, but can still be read and written from the parent value.

```ts
import { craftUse, state } from '@craft-ts/core';
import {
  insertForm,
  insertFormAttributes,
  insertSubFormField,
  splitLens,
  cRequired,
} from '@craft-ts/core';

const appointmentFormState = yield* state(
  'appointmentFormState',
  '2026-05-10 12:00',
  insertForm(
    insertSubFormField(
      'date',
      splitLens(' ', 0),
      insertFormAttributes(() => ({
        validators: [cRequired()],
      })),
    ),
    insertSubFormField('time', splitLens(' ', 1)),
  ),
);

const form = appointmentFormState.form;
const dateField = form.selectDate();
const timeField = form.selectTime();

console.log(craftUse(dateField.value())); // '2026-05-10'
console.log(craftUse(timeField.value())); // '12:00'

dateField.set('2026-05-11');
timeField.set('09:30');

console.log(yield* appointmentFormState()); // '2026-05-11 09:30'
```

## Editable keyed rows

A keyed row's identity must be stable across rendering and editing: use the same
item id for `forNode`'s `track` and for writes. A row index is a position, not
an identity; after removing a preceding item, a bound positional field can
follow another item.

```ts
// Rejected: the row follows the ID, but the directive binds a position.
forNode(items, { track: (item) => item.id }, (_item, index) =>
  input('item-title', { type: 'text', 'aria-label': 'Title' }).pipe(
    CraftFieldDirective(function* () {
      return itemsForm.item(yield* index()).title;
    }),
  ),
);
```

Use `insertForm({ identifier })` for a root array and
`insertSelectFormTree(name, { identifier })` for a nested array. Here the root
form exposes `selectFields()`, and that sub-form exposes `selectField(id)` and
`items()`:

```ts
type Field = { id: string; title: string };
const fields: Field[] = [
  { id: 'a', title: 'Alpha' },
  { id: 'b', title: 'Beta' },
];

// Inside a Craft service generator:
const board =
  yield* state(
    'board',
    { fields },
    insertForm(
      insertSelectFormTree(
        'fields',
        insertSelectFormTree<Field[], 'field', string>('field', {
          identifier: ({ item }) => item.id,
        }),
      ),
    ),
  );

const fieldList = board.form.selectFields();
const beta = fieldList.selectField('b');
if (beta) {
  // The field handle can be passed directly to a template binding.
  input('beta-title', { type: 'text', 'aria-label': 'Title' }).pipe(
    CraftFieldDirective(beta.title),
  );
}
```

An identifier must be unique within the array and must not change while editing.
`items()` returns the handles in current array order. A retained handle for B
continues to read and write B if A is deleted or the array is reordered. After
B is removed, selecting B returns `undefined` and old field bindings cannot
mutate the remaining items. The positional `selectField(index)` API is unchanged
when no identifier is configured.

### Reading an exposed form member from a component

A service can expose a field with `craftExpose`. A component then reads it
through the service shortcut, and a shortcut chain resolves with `yield*`:

```ts
// In the service:
yield* craftExpose('fields', board.form.selectFields());

// In a component, binding the field of the row whose id is `id`:
CraftFieldDirective(function* () {
  return yield* Board.fields.selectField(id).title();
});
```

A call on the chain without `yield*` returns a generator, not a value:
`Board.fields.selectField(id).title()` is typed `Generator`, so it cannot be
used as a string or a field. The identifier is resolved when the field is
written, so a row stays bound after an earlier row is removed.

Use `insertSubFormField` with a `FieldLens` for a derived branch whose value
is not stored directly. The Mega Form example keeps one array state, renders
with `forms()` and `items()`, and uses `CraftFieldDirective` on each text input.
Add and remove remain separate collection actions.

The `no-positional-form-binding-in-keyed-row` Oxlint rule is an error without
autofix. It diagnoses only a directly property-keyed `forNode` track (for
example `item.id`) with an inline renderer whose second argument is the index,
when the row's index feeds `.item(...)` in a `CraftFieldDirective` argument,
including a simple inline selector or a `const` alias. It does not diagnose
position-based tracking, plain display reads, or bindings hidden behind opaque
helpers or another component. Review these cases manually.

## See Also

- [Forms overview](/guide/forms/)
- [Validation](/guide/forms/validation)
