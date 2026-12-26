import type { PropsOf } from '@craft-ts/component';
import type { Equal, Expect } from 'test-type';
import type TaskBoard from '../primitives/state-machine-list/task-board';
import type { taskBoardTsrx } from './task-board-tsrx.tsrx';

type IsAny<T> = 0 extends 1 & T ? true : false;

// Vérifié par `typecheck-spec`, comme pour la première page.
export type NotAny = Expect<Equal<IsAny<typeof taskBoardTsrx>, false>>;
export type SameProps = Expect<
  Equal<PropsOf<typeof taskBoardTsrx>, PropsOf<typeof TaskBoard>>
>;

it('a son critère vérifié par le compilateur de types', () => {
  const proof: [NotAny, SameProps] = [true, true];
  expect(proof).toHaveLength(2);
});
