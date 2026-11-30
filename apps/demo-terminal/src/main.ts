/**
 * The platform: the only file that knows it runs in a terminal. It picks the
 * host and mounts the app into it; the app itself (`app/`) is plain Craft.
 *
 *   npx nx start demo-terminal     (or: node apps/demo-terminal/run.mjs)
 *
 * ↑/↓ or a click select a task, the wheel scrolls, Enter marks it done,
 * Ctrl+C quits. The board takes the terminal's width and follows it when
 * the window is resized.
 */
import {
  bootstrapCraftOnHost,
  createCraftTerminalHost,
} from '@craft-ts/component';
import { TaskBoard } from './app/task-board';

const host = createCraftTerminalHost({
  output: process.stdout,
  input: process.stdin,
  onInterrupt: () => {
    app.destroy();
    host.close();
    process.exit(0);
  },
});
const app = bootstrapCraftOnHost(TaskBoard, { host, root: host.root });
