import {
  button,
  craftComponent,
  div,
  forNode,
  heading,
  input,
  li,
  p,
  section,
  span,
  ul,
  withComponentProviders,
  type Input,
} from '@craft-ts/component';
import { eventValue } from '../../../event-value';
import {
  craftService,
  craftComputed,
  craftStateMachine,
  insertStateMachinePipe,
  initStateMachine,
  on$,
  source$,
  state,
  transitionStep,
  withBackNavigation,
  withStateMachineHistory,
  craftExpose,
  type CraftServiceInput,
  craftMethod,
} from '@craft-ts/core';
import { example } from '../../shared/example.style';
import { taskBoard } from './task-board.style';
import { buttonUi, badgeUi } from '@craft-ts/ui/style';

type Task = {
  readonly id: string;
  readonly title: string;
};

const TASKS: readonly Task[] = [
  { id: 'craft-2941', title: 'Type the transitions record' },
  { id: 'craft-3007', title: 'Anchor the history on the entity' },
  { id: 'craft-3102', title: 'Stop numbering singletons' },
];

/**
 * One row, one machine, one history.
 *
 * Every row builds the same code, so the machines are indistinguishable by
 * name — they are told apart by their host chain, which carries the ordinal of
 * the component instance that holds them. That is what keeps each row's
 * snapshot capturing its own primitives and nobody else's.
 */
export const { TaskRowView, provideTaskRowView } = craftService(
  { name: 'taskRowView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: { readonly task: CraftServiceInput<Task> };
  }) {
    const { task } = inputs.$provided;

    const { id, title } = yield* task();
    yield* craftStateMachine(
      'machine',

      function* () {
        const note = yield* state('note', '', function* ({ set }) {
          yield* craftMethod('to', (value: string) => set(value));
        });
        const start$ = yield* source$<void>('start$');
        const finish$ = yield* source$<void>('finish$');
        const reopen$ = yield* source$<void>('reopen$');

        return { note, start$, finish$, reopen$ };
      },

      function* (context, transit) {
        return {
          todo: transitionStep(function* () {
            yield* initStateMachine(() => transit());
            yield* on$(context.reopen$, () => transit());
          }),
          doing: transitionStep(function* () {
            yield* on$(context.start$, () => transit());
          }),
          done: transitionStep(function* () {
            yield* on$(context.finish$, () => transit());
          }),
        };
      },

      function* (context) {
        return {
          todo: { note: context.note },
          doing: { note: context.note },
          done: { note: context.note },
        };
      },

      // The anchor comes from the DATA, not from the order the row happened to
      // be created in: reload the page, reorder the list, the history of
      // `craft-3007` is still the history of `craft-3007`.
      insertStateMachinePipe(
        withStateMachineHistory(
          {
            persist: { storeName: 'demo', key: () => `task-${id}` },
          },
          withBackNavigation(),
        ),
        function* (machineContext) {
          // The history members exposed by the member above.
          const history = machineContext.insertions;
          yield* craftExpose('note', machineContext.context.note);
          yield* craftMethod('setNote', function* (value: string) {
            yield* machineContext.context.note.to(value);
          });
          yield* craftComputed('step', function* () {
            return (yield* machineContext.currentStep()) ?? 'todo';
          });
          yield* craftComputed('isTodo', function* () {
            return (yield* machineContext.currentStep()) === 'todo';
          });
          yield* craftComputed('isDoing', function* () {
            return (yield* machineContext.currentStep()) === 'doing';
          });
          yield* craftComputed('isDone', function* () {
            return (yield* machineContext.currentStep()) === 'done';
          });
          yield* craftComputed('startDisabled', function* () {
            return (yield* machineContext.currentStep()) !== 'todo';
          });
          yield* craftComputed('finishDisabled', function* () {
            return (yield* machineContext.currentStep()) !== 'doing';
          });
          yield* craftComputed('reopenDisabled', function* () {
            return (yield* machineContext.currentStep()) === 'todo';
          });
          yield* craftComputed('historyLabel', function* () {
            const entries = yield* history.history();
            const cursor = yield* history.historyCursor();
            return `${title} · moment ${cursor + 1}/${entries.length}`;
          });
          yield* craftComputed('backDisabled', function* () {
            return !(yield* history.canGoBack());
          });
          yield* craftComputed('forwardDisabled', function* () {
            return !(yield* history.canGoForward());
          });
          yield* craftMethod('start', () =>
            machineContext.context.start$.emit(),
          );
          yield* craftMethod('finish', () =>
            machineContext.context.finish$.emit(),
          );
          yield* craftMethod('reopen', () =>
            machineContext.context.reopen$.emit(),
          );
        },
      ),
    );

    yield* craftExpose('title', title);
    yield* craftExpose('id', id);
  },
);

const TaskRow = craftComponent(
  'TaskRow',
  (_inputs: { readonly task: Input<Task> }) =>
    li({ class: taskBoard.row }, [
      div({ class: taskBoard.head }, [
        span({ class: taskBoard.title }, function* () {
          const { title } = yield* TaskRowView();
          return title;
        }),
        span(
          {
            class: badgeUi.root,
            'data-tone': 'info',
            'data-testid': 'task-step',
          },
          function* () {
            const { machine } = yield* TaskRowView();
            return yield* machine.step();
          },
        ),
      ]),

      input('task-note', {
        type: 'text',
        class: example.input,
        'data-exampleField': 'wide',
        placeholder: 'Note recorded with each move…',
        value: function* () {
          const { machine } = yield* TaskRowView();
          return yield* machine.note();
        },
        *input(event) {
          yield* (yield* TaskRowView()).machine.setNote(eventValue(event));
        },
      }),

      div({ class: example.row }, [
        button(
          'task-start',
          {
            class: buttonUi.root,
            'data-variant': 'primary',
            type: 'button',
            disabled: function* () {
              const { machine } = yield* TaskRowView();
              return yield* machine.startDisabled();
            },
            click: TaskRowView.machine.start,
          },
          'Start',
        ),
        button(
          'task-finish',
          {
            class: buttonUi.root,
            'data-variant': 'primary',
            type: 'button',
            disabled: function* () {
              const { machine } = yield* TaskRowView();
              return yield* machine.finishDisabled();
            },
            click: TaskRowView.machine.finish,
          },
          'Finish',
        ),
        button(
          'task-reopen',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            disabled: function* () {
              const { machine } = yield* TaskRowView();
              return yield* machine.reopenDisabled();
            },
            click: TaskRowView.machine.reopen,
          },
          'Reopen',
        ),
      ]),

      div({ class: example.row }, [
        button(
          'task-back',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            disabled: function* () {
              const { machine } = yield* TaskRowView();
              return yield* machine.backDisabled();
            },
            click: TaskRowView.machine.back,
          },
          '← Back',
        ),
        button(
          'task-forward',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            disabled: function* () {
              const { machine } = yield* TaskRowView();
              return yield* machine.forwardDisabled();
            },
            click: TaskRowView.machine.forward,
          },
          'Forward →',
        ),
        span({ class: example.hint }, function* () {
          const { machine } = yield* TaskRowView();
          return yield* machine.historyLabel();
        }),
      ]),
    ]),
).pipe(withComponentProviders(({ task }) => [provideTaskRowView({ task })]));

const TaskBoardStateMachineList = craftComponent(
  'TaskBoardStateMachineList',
  () =>
    section({ class: example.card }, [
      heading({ class: example.title }, 'State machine — one per row'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'Three rows, three machines, three histories. Rewinding one row leaves the others alone, and each history is anchored on the task id — so it survives a reload and a reorder.',
      ),
      ul(
        { class: example.list },
        forNode(TASKS, { track: (task) => task.id }, (task) =>
          TaskRow({
            task: task,
          }),
        ),
      ),
    ]),
);

export default TaskBoardStateMachineList;
