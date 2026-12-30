# Recording and privacy

Session recording is opt-in: no session is recorded until your application
provides one of these two providers from `@craft-ts/ai`.

- `provideSendContextToAi` adds the [context panel](/guide/ai/send-context-webhook)
  and, unless you pass `capture: false`, the recorder below.
- `provideCraftDebugSessionCapture` adds the recorder alone.

Once provided, recording **starts with the application** by default. Guard the
provider with `import.meta.env.DEV` if it must not run in production, as in the
[minimal setup](/guide/ai/send-context-webhook#minimal-setup).

## What is recorded

While a recording clip is active, the recorder keeps:

- **Interactions** with elements rendered by Craft and with native form
  controls: event type, selector, click coordinates, scroll position, and up to
  60 characters of the accessible name of the element acted on (not for
  sensitive fields).
- **Keys** for keyboard events handled by a template (`key` and `code`). They are
  recorded even when input values are not, except in sensitive fields.
- **State** of Craft primitives, at the first interaction and when it changes,
  and method and query calls made during an interaction.
- **Failures** of a `query`, a `mutation` or an `asyncProcess`: the tag and the
  payload of a `craftException`, or the name and the message of a thrown error.
  A replay restores them, without running the loader. It restores the error as
  a new `Error` with that name and message: an `instanceof` on your own error
  class is false. Resources declared with an `identifier` are not restored this
  way.
- **HTTP calls made through the Craft HTTP client**: method, URL, params,
  payload, and the response or error.
- **Navigation**, route activation, and component creation and destruction.
- **Craft persisted storage values**, when restored and at the first interaction.
- **Dialogs**: `alert` and `confirm` messages and results.
- **Environment signals**: viewport, scroll, long tasks and slow events. When the
  session is sent to a server with `webSocketUrl`, also a browser profile (user
  agent, platform, screen, language, time zone, color scheme).

Messages of WebSockets and Workers are recorded only when you declare a replay
adapter for them.

The context panel can also collect what is on screen: the elements you select,
app snapshot reports and, when you ask for it, the DOM and computed CSS of a
component or of the whole page. Private texts and values are replaced by
`[REDACTED]` before **Send** or **Copy prompt**. No screenshot is taken.

## Options and defaults

`provideSendContextToAi` options:

| Option               | Default                       | Effect                                                                                                      |
| -------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `recording`          | `true`                        | Start recording with the application.                                                                       |
| `capture`            | `true`                        | Add the recorder. `false` if you provide it yourself.                                                       |
| `captureHover`       | on, except in Vite production | Record hover.                                                                                               |
| `captureFocusActive` | on, except in Vite production | Record focus and active states.                                                                             |
| `endpoint`           | none                          | Where **Send** posts the report.                                                                            |
| `captureTextContent` | `false`                       | Send the texts and values of the page. Sensitive areas and fields, email addresses and secrets stay masked. |

It also accepts `theme`, `launcherLabel` and `sendButtonLabel`, which change the
interface only. It does not turn on input values or browser storage.

`provideCraftDebugSessionCapture` options:

| Option                        | Default                       | Effect                                                                                  |
| ----------------------------- | ----------------------------- | --------------------------------------------------------------------------------------- |
| `recording`                   | `true`                        | Start recording with the application.                                                   |
| `webSocketUrl`                | none                          | Stream the session to a server. Without it, events stay in memory.                      |
| `captureInputValues`          | `false`                       | Record what is typed. Per element: `data-debug-session-capture-value="true"`.           |
| `captureSensitiveInputValues` | `false`                       | Also record sensitive fields. Only applies together with input values.                  |
| `captureBrowserStorage`       | `false`                       | Record browser storage. Requires a loopback `webSocketUrl`.                             |
| `captureReplayArguments`      | `false`                       | Experimental, loopback only. Adds `fetch`/XHR headers and bodies, and method arguments. |
| `captureReplaySnapshots`      | off                           | Periodic replay snapshots (`appVersion`, `debounceMs`).                                 |
| `capturePromptValues`         | `false`                       | Record the answers typed in `prompt` dialogs.                                           |
| `captureHover`                | on, except in Vite production | Record hover.                                                                           |
| `captureFocusActive`          | on, except in Vite production | Record focus and active states.                                                         |

With `recording: false`, nothing is recorded until someone clicks **Record**.
Events are kept in memory without a size limit.

## Masking and its limits

In the recorded timeline, values under names that look secret are replaced by
`[REDACTED]` or by a reference: `password`, `passwd`, `secret`, `token`,
`authorization`, `cookie`, API keys, private keys, and names built on them such
as `clientSecret`. JSON Web Tokens and sensitive URL parameters are masked too.
In the payload of a recorded exception, texts such as `password=…` and email
addresses are masked too. A field is treated as sensitive from its type, its
`autocomplete`, its name, or the `data-craft-sensitive` attribute. When a value
is withheld, the console can show `CRAFT_RECORDING_SENSITIVE_WITHHELD`.

**Send** and **Copy prompt** also mask the page itself. Tags, structure, test ids,
classes, roles and styles stay, with the texts of buttons, headings, field
labels, tabs and menu entries. A person's name written in a heading or a button
is therefore sent. This does not change the recording: an archived session
follows the rules above. Custom renderers receive unmasked events, and the fields
added by an event enricher are sent as they are. See
[What is masked](/guide/ai/send-context-webhook#what-is-masked).

This is **a safety net, not a guarantee**. A secret stored under another name,
written in free text, or passed as a positional argument is recorded. In a
recording, personal data is not detected. Read a report before you share it: it
describes what was on screen and can hold application state.

Recordings made with version 0.13 or earlier can contain secrets.

## Where the data goes

- **Without `endpoint` or `webSocketUrl`**, it stays in the memory of the browser
  tab. It leaves when you use **Copy prompt**, through your clipboard.
- **With `endpoint`**, **Send** posts the report as JSON to that URL.
  In both cases, use **Preview** to read exactly what will be copied or posted.
- **With `webSocketUrl`**, the session is streamed to that server while
  recording. An archived session ends after 30 minutes without input.

`provideCraftDevTools`, from `@craft-ts/core`, is separate. It records no
session, but it sends what Craft's console service logs, arguments included, to
the log server (`logServerUrl`, a local address by default).

## Retention on the log server

[`@craft-ts/log-server`](https://www.npmjs.com/package/@craft-ts/log-server)
listens on `127.0.0.1:4319` by default.

- Logs go to `./.logs`: files of 5 MiB, 5 rotated files kept.
- Sessions go to `.debug-sessions` in the folder it starts from, or to
  `DEBUG_SESSION_DIR`.
- It keeps 100 sessions (`DEBUG_SESSION_MAX_SESSIONS`) for 30 days
  (`DEBUG_SESSION_RETENTION_DAYS`), and prunes on start and on writes.
- Guided resume checkpoints, under `checkpoints` in the session folder, hold
  browser storage and tokens **in clear text**.

Keep these folders out of version control and shared drives.

## Turn it off completely

1. Remove `provideSendContextToAi` and `provideCraftDebugSessionCapture` from
   your providers. `@craft-ts/core` and `@craft-ts/component` never load the
   recorder by themselves.
2. To stop log forwarding too, remove `provideCraftDevTools`.
3. Delete what was stored: a session from the dashboard or with
   `DELETE /sessions/:id`, or the whole `.debug-sessions` and `.logs` folders.

`recording: false` only prevents the automatic start. The **Stop** button of the
panel ends the current clip.
