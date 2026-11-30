# demo-terminal

A Craft app that runs in a terminal instead of a browser: the same `craftService`, `craftComponent`,
`state`, `craftComputed` and `forNode` as a web app, rendered with ANSI escapes on a screen of
characters. No browser, no DOM, no jsdom, not even in the tests.

```bash
npx nx start demo-terminal        # or: node apps/demo-terminal/run.mjs
npx nx test demo-terminal
npx nx typecheck demo-terminal
npx nx lint demo-terminal
```

↑/↓ or a click select a task, the mouse wheel scrolls the list, Enter marks a task done, Ctrl+C
quits. The board takes the terminal's width and follows it when the window is resized.

```
┌ Tasks · 2/8 done ────────────┐
│ [✔ Wire the host]            │
│ ✔ Draw with ANSI             │
│ · Read the keys              │
│ · Click with the mouse       │
│ · Scroll inside a box        │
└─────────────────────── 1-5/8 ┘
↑↓ or click: select ⏎ done ^C q…
```

## What runs where

| File                    | Knows about                 | What it is                                                                       |
| ----------------------- | --------------------------- | -------------------------------------------------------------------------------- |
| `src/app/tasks.ts`      | nothing                     | The state: a `craftService` with the tasks, the selection and two computeds      |
| `src/app/task-board.ts` | the text vocabulary         | The view, written with `textUi` (`box`, `row`, `text`) instead of HTML           |
| `src/main.ts`           | the terminal                | The platform: creates the terminal host and mounts the app into it               |
| `src/app/*.spec.ts`     | the text host, fake streams | The app run off-terminal: the screen read as strings, keys pressed, ANSI checked |
| `run.mjs`               | Node                        | Runs `main.ts` from source through Vite's module runner (no build step)          |

The platform is one file. Changing it means choosing another host, not rewriting the app.

## How a Craft app gets onto another platform

Craft's renderer never touches the DOM directly. It calls a **host** (`CraftHost<Node>`): create an
element, a text, insert, remove, set a property, add a listener. The browser host does that on the
DOM; the hosts used here do it on plain objects.

- `createCraftTextHost()` keeps the tree in memory and lays it out as lines of text: `box` stacks
  its children (with a border, a title, a fixed `height` that scrolls), `row` puts them side by
  side, `text` is one line (`inverse`, `color`, `background`). Specs mount the app on it and read
  `host.frame(root)`.
- `createCraftTerminalHost({ output, input })` is the text host drawn on a real terminal:
  alternate screen, raw mode, ANSI colours, SGR mouse reports. Every change to the tree redraws
  the screen once, a microtask later. Keys arrive as `keydown` events with the DOM's names
  (`ArrowDown`, `Enter`, `Escape`), clicks as `click` on the deepest element under the pointer, the
  wheel as `wheel` (it scrolls the box under the pointer unless the app calls `preventDefault`).
- `bootstrapCraftOnHost(App, { host, root })` starts the app on a host: the same injector,
  providers and app initialisers as a browser bootstrap, without the browser platform.

A host declares the tags it can show (`host.elements`). Mounting a component that renders another
tag is a compile error at the mount site, and a `CraftHostElementError` at run time:

```ts
const htmlOnly = createCraftTestHost({ elements: new Set(['div', 'span']) });
// @ts-expect-error -- TaskBoard renders `box`, `row`, `text`
bootstrapCraftOnHost(TaskBoard, { host: htmlOnly, root });
```

## Writing handlers for a host

Handlers are the same as in the browser:

- A plain function handler runs the action it returns: `keydown: () => tasks.selected.up()`.
- A generator handler runs actions with `yield*`. A `return` from a generator handler does **not**
  run the action:

  ```ts
  click: function* () {
    yield* Tasks.selected.select((yield* line()).index);
  },
  ```

- Read the state the handler needs inside the handler (`yield* Tasks.selected()`) rather than in
  the component body. The board's body then reads nothing and runs once, instead of on every key.

## Limits

- The text vocabulary is three tags. No text input, no layout beyond stacking and rows, background
  colour on `text` lines only.
- Wide characters (CJK, emoji) count as two cells from a short table of ranges, not the full
  Unicode East Asian Width table.
- The terminal host reads left clicks and the wheel only; other buttons and drags are ignored.
