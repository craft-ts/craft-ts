// Copie de `../primitives/state-machine-list/task-board.ts` écrite en `.tsrx`.
// Le service et sa machine sont ceux de l'original : seule la vue est réécrite.
import { craftComponent, type Input } from '@craft-ts/component';
import { withProviders } from '@craft-ts/core';
import { badgeUi, buttonUi } from '@craft-ts/ui/style';
import {
  provideTaskRowView,
  TaskRowView,
} from '../primitives/state-machine-list/task-board';
import { taskBoard } from '../primitives/state-machine-list/task-board.style';
import { example } from '../shared/example.style';

type Task = {
  readonly id: string;
  readonly title: string;
};

const TASKS: readonly Task[] = [
  { id: 'craft-2941', title: 'Type the transitions record' },
  { id: 'craft-3007', title: 'Anchor the history on the entity' },
  { id: 'craft-3102', title: 'Stop numbering singletons' },
];

const taskRowTsrx = craftComponent('taskRowTsrx', function* (_inputs: { readonly task: Input<Task> }) {
  return <li class={taskBoard.row}>
    <div class={taskBoard.head}>
      <span class={taskBoard.title}>{(yield* TaskRowView()).title}</span>
      <span class={badgeUi.root} data-tone="info" data-testid="task-step">
        {yield* (yield* TaskRowView()).machine.step()}
      </span>
    </div>
    <input
      node="task-note"
      type="text"
      class={example.input}
      data-exampleField="wide"
      placeholder="Note recorded with each move…"
      value={yield* (yield* TaskRowView()).machine.note()}
      onInput={function* (event) {
        yield* (yield* TaskRowView()).machine.setNote(event.currentTarget.value);
      }}
    />
    <div class={example.row}>
      <button
        node="task-start"
        class={buttonUi.root}
        data-variant="primary"
        type="button"
        disabled={yield* (yield* TaskRowView()).machine.startDisabled()}
        click={TaskRowView.machine.start}
      >
        Start
      </button>
      <button
        node="task-finish"
        class={buttonUi.root}
        data-variant="primary"
        type="button"
        disabled={yield* (yield* TaskRowView()).machine.finishDisabled()}
        click={TaskRowView.machine.finish}
      >
        Finish
      </button>
      <button
        node="task-reopen"
        type="button"
        class={buttonUi.root}
        data-variant="secondary"
        disabled={yield* (yield* TaskRowView()).machine.reopenDisabled()}
        click={TaskRowView.machine.reopen}
      >
        Reopen
      </button>
    </div>
    <div class={example.row}>
      <button
        node="task-back"
        type="button"
        class={buttonUi.root}
        data-variant="secondary"
        disabled={yield* (yield* TaskRowView()).machine.backDisabled()}
        click={TaskRowView.machine.back}
      >
        ← Back
      </button>
      <button
        node="task-forward"
        type="button"
        class={buttonUi.root}
        data-variant="secondary"
        disabled={yield* (yield* TaskRowView()).machine.forwardDisabled()}
        click={TaskRowView.machine.forward}
      >
        Forward →
      </button>
      <span class={example.hint}>{yield* (yield* TaskRowView()).machine.historyLabel()}</span>
    </div>
  </li>;
}).pipe(withProviders(({ task }) => [provideTaskRowView({ task })]));

export const taskBoardTsrx = craftComponent('taskBoardTsrx', () =>
  <section class={example.card}>
    <heading class={example.title}>State machine — one per row</heading>
    <p class={example.text} data-exampleText="muted">
      Three rows, three machines, three histories. Rewinding one row leaves the others alone, and each history is anchored on the task id — so it survives a reload and a reorder.
    </p>
    <ul class={example.list}>
      @for (const task of TASKS; key task.id) {
        <taskRowTsrx task={task} />
      }
    </ul>
  </section>,
);

export default taskBoardTsrx;
