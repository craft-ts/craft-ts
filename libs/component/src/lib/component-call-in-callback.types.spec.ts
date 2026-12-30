import { describe, it } from 'vitest';
import {
  callProps,
  craftComponent,
  craftGenericComponent,
  forNode,
  ifNode,
  span,
  ul,
  type Input,
} from '../index';

type Task = { readonly id: string };
const tasks: readonly Task[] = [];

const CallbackRow = craftComponent(
  'CallbackRow',
  (_inputs: { readonly task: Input<Task> }) => span('row'),
);

// Never run: only its types matter. A callback of the template expects any
// node, which used to infer the props of the call as `any`.
function calls() {
  const track = (task: Task) => task.id;

  forNode(tasks, { track }, (task) => CallbackRow({ task }));

  // @ts-expect-error -- `task` is missing.
  forNode(tasks, { track }, () => CallbackRow({}));

  ul(
    {},
    // @ts-expect-error -- `task` is missing.
    forNode(tasks, { track }, () => CallbackRow({})),
  );

  forNode(tasks, { track }, () => {
    // @ts-expect-error -- `task` is missing.
    return CallbackRow({});
  });

  ifNode(
    'callbackRow',
    function* () {
      return true;
    },
    // @ts-expect-error -- `task` is missing.
    () => CallbackRow({}),
    // @ts-expect-error -- `task` is missing.
    () => CallbackRow({}),
  );
}

const GenericRow = craftGenericComponent(
  'CallbackGenericRow',
  <T>(_inputs: { readonly value: Input<T>; readonly label: Input<string> }) =>
    span('row'),
  callProps,
);

function genericCalls() {
  const track = (task: Task) => task.id;

  forNode(tasks, { track }, (task) =>
    GenericRow({ value: task, label: 'first' }),
  );

  // @ts-expect-error -- both inputs are missing.
  forNode(tasks, { track }, () => GenericRow({}));

  // @ts-expect-error -- `label` is missing.
  forNode(tasks, { track }, (task) => GenericRow({ value: task }));
}

describe('a component called in a template callback', () => {
  it('still requires its inputs', () => {
    void [calls, genericCalls];
  });
});
