# 8. Build a form

**Goal:** a "new task" form with validation and submission, derived from state.

## A form is a state

There is no `FormBuilder`. `insertForm` derives a form from a state:

`src/app/tasks/task-list.service.ts`:

<<< @/tests/snippets/learn/08-forms/src/app/tasks/task-list.service.ts

- `insertForm` takes a generator that receives the form. Each call in it is typed
  by the context it is given.
- `selectFormTree(form, 'title', …)` declares the field. It is lazy: the branch is
  created when you call `selectTitle()`.
- `formAttributes` adds the validators to that field.
- `cRequired` and `cMaxLength` are built-in validators. Others are on
  [Validation](/guide/forms/validation).
- `insertFormSubmit(addTask)` wires submission to the mutation, so the form knows
  when it is submitting. `addTask` now takes `{ title }`, the value of the form.

## The page

The component becomes a generator again, to read the field:

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/08-forms/src/app/tasks/tasks.ts

- `CraftFieldDirective` binds the input to the field.
- `fieldErrorNode.exhaustive` requires a message for every validator.
- `noValidate` lets your messages replace the browser's own.

Submit an empty form to see the validation message, then a title that already
exists. The input keeps its text after a successful submit.

See [Forms](/guide/forms/) for nested forms and reshaping server errors.

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 7. Put state in the URL](/learn/07-url-state)

[9. Wire up routing →](/learn/09-routing)

</div>
