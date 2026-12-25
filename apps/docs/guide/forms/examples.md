# Complete form examples

Two forms end to end, assembling the pieces from the other pages: a flat creation
form with validation and submission, then a nested one.

**Read this after** [the overview](/guide/forms/) — these examples don't
introduce anything new, they show the parts fitting together.

## Creation form with validation

<<< @/tests/snippets/guide/forms/context-first/examples.spec.ts#creation-form

## Complex Nested Form

`selectFormTree` calls nest as deep as the state does. For an array, give the
entries an `identifier`: each item is then typed, and its field stays attached
to the same entry when the array is reordered. See
[editable keyed rows](/guide/forms/nested#editable-keyed-rows).

<<< @/tests/snippets/guide/forms/context-first/examples.spec.ts#nested-form

## See Also

- [Forms overview](/guide/forms/)
- [Validators](/guide/forms/validation)
- [Nested forms](/guide/forms/nested)
