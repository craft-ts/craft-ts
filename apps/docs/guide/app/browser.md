---
description: "@craft-ts/browser: media queries, window size, clipboard and element directives as craft-ts primitives, with fakes to test them."
---

# Browser values, clipboard and element directives

`@craft-ts/browser` turns what only the browser knows into craft-ts primitives:
media queries, the window size, the clipboard, and what happens to one element.

## Install

```bash
npm install @craft-ts/browser
```

It needs `@craft-ts/core` of the same version. It has three entry points:

| Import                      | What it holds                                                 |
| --------------------------- | ------------------------------------------------------------- |
| `@craft-ts/browser`         | The values, `copyText` and `provideCraftBrowser`              |
| `@craft-ts/browser/element` | Node directives for one element                               |
| `@craft-ts/browser/testing` | `createFakeBrowser` and `createFakeElementBrowser`, for tests |

## Read a browser value

A value is read-only and follows the browser:

<<< @/tests/snippets/guide/app/browser/values.spec.ts#values

`server` is required. It is the value on the server, and the value of the first
pass when a server render is resumed, so that hydration matches. The browser's
value follows right after. A client render without a server render reads the
browser at once.

Sources reading the same query share one listener, removed when the last scope
reading it is destroyed. Without `matchMedia`, or for a query the browser cannot
parse, the value stays `server`; an unparsable query is reported on the console
in dev mode.

`preferredReducedMotion` and `windowSize` work the same way:

<<< @/tests/snippets/guide/app/browser/window-size.spec.ts#window-size

`windowSize` renders only when a dimension changes.

## Copy a text

`copyText(text)` runs in a `mutation` loader, started by a user gesture. It has
three failures, typed in `copy.exceptions()`:

| Tag                      | When                                                                             |
| ------------------------ | -------------------------------------------------------------------------------- |
| `CLIPBOARD_UNAVAILABLE`  | No clipboard: server, insecure context, old browser                              |
| `CLIPBOARD_DENIED`       | The browser refused the permission (`NotAllowedError`), given in `payload.cause` |
| `CLIPBOARD_WRITE_FAILED` | The write failed for any other reason, given in `payload.cause`                  |

Show each of them to the person. Here the service computes the label of the
button, and "Copied" is derived from the mutation, with no timer to clear by
hand:

<<< @/tests/snippets/guide/app/browser/copy-link.spec.ts#copy-link

## Element directives

`@craft-ts/browser/element` holds node directives for one element. They do
nothing on the server or during a replay session, and let go with their node.

<<< @/tests/snippets/guide/app/browser/elements.spec.ts#elements

- `focusOnMount` focuses the element once it is in the page. When a server
  render is resumed, it leaves a focus the person already moved, and does not
  scroll.
- `elementSize` reports the content box, one task after the layout, so that
  resizing from the handler does not loop.
- `elementVisibility` takes `rootSelector` (an ancestor), `rootMargin` and
  `threshold`. A value the browser refuses, here or in `reachEnd`, is a defect
  of the program: an uncaught `Error` names the directive, the option and the
  value.
- `reachEnd` signals once each time the element comes into view. While
  `reachEndEnabled` is false, nothing is observed; turning it true looks again.
- `dismissable` asks for a dismissal on Escape, or on a press released outside;
  a scroll is not one. Escape reaches the top menu only. Keep the toggle button
  inside the element.

A browser without `ResizeObserver` or `IntersectionObserver` leaves the element
unobserved, with a warning in dev mode.

### Failures in a handler

Handle an exception raised in a directive handler in the handler itself. A
`catchNode` above the element does not receive it, and the compiler refuses the
component.

<<< @/tests/snippets/guide/app/browser/handler-exceptions.spec.ts#handler

A handler runs synchronously. Do not call `copyText`, or any asynchronous
program, from it: the compiler refuses it. Call a method that starts a
`mutation`, as the `click` of the copy example does, and read its failures in
`copy.exceptions()`.

## Test with a fake browser

`createFakeBrowser` answers media queries, window size and clipboard. Give its
`environment` to `provideCraftBrowser`; no global is replaced. This test of the
copy button also goes through the three failures:

<<< @/tests/snippets/guide/app/browser/copy-link.spec.ts#copy-test

Change what it answers with `setMedia`, `rejectMedia`, `resize` and
`setClipboard`; read `clipboardWrites`, `matchMediaCalls`, `listenerCount` and
`windowListenerCount`. For element directives, `createFakeElementBrowser` drives
both observers with `resize(element, size)` and
`intersect(element, isVisible)`.

## Record and replay

<<< @/tests/snippets/guide/app/browser/recording.spec.ts#recording

With `provideCraftBrowser()`, a debug session records each value and its
changes, and a replay feeds them back without calling `matchMedia`. Without it
the sources work, but are neither recorded nor replayed.

What a replay does:

- Accessibility preferences (`prefers-reduced-motion`, `prefers-contrast`,
  `forced-colors`, `inverted-colors`…) can reveal a disability. They are never
  recorded: a replay shows their `server` value.
- While a window is dragged, the page follows every change but the session
  keeps one window size per 80 ms, the last one included.
- `copyText` never writes to the clipboard. A session records that the mutation
  ran and how it ended, not its argument: a replay shows a recorded failure
  again, with the name and message of its cause. A text you keep in a `state` is
  recorded like any other state.
- Element directives observe nothing while a replay is under way.

## Limits

- `dismissable` has never been tried on an iOS device.
- `dismissable` does not see a press inside an iframe.
