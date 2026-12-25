import {
  alignItems,
  craftStyles,
  defineStateAxis,
  display,
  gap,
  space,
  textDecorationLine,
  when,
} from '@craft-ts/style';

export const taskDone = defineStateAxis('done', ['true', 'false']);

export const taskList = craftStyles('taskList', {
  item: [
    display.flex,
    alignItems.center,
    gap(space(2)),
    when(taskDone.true, [textDecorationLine.lineThrough]),
  ],
});
