# Send application context to AI

`provideSendContextToAi` (from `@craft-ts/ai`) adds a developer-oriented context
inspector to a Craft application. It is useful when an AI assistant needs more than a copied error
message: the selected component, the recent user journey, the relevant app
state, and optionally the DOM and computed CSS.

Typical uses include:

- asking an AI assistant to explain or fix a broken screen;
- preparing a reproducible bug report or a support ticket;
- investigating a failed HTTP request, navigation, mutation, or query;
- sending a consistent, structured context to an internal debugging agent.

The feature is user-driven. It does not call an AI service by itself. Without
an `endpoint`, everything stays in the browser and the user copies the prompt
when they choose to. Recording defaults to `true` and starts a session clip
automatically at app startup; set it to `false` to wait until the user clicks
**Record**. In either mode, the user can stop and manually start recording from
the timeline controls. Events are only captured while a recording clip is active.

## Minimal setup

Register the provider once in the application providers. The default UI then
adds a `✦ Report` launcher in the bottom-right corner and a context menu to
Craft component hosts. Drag the grip icon beside the launcher to move it out
of the way. The launcher stays within the viewport and keeps its position when
the chat opens and closes. The grip also accepts arrow keys; double-click it to
restore the application's default position.

The minimal setup uses the default session recording behavior: **recording
starts with the application**, before anyone opens the panel. The
`import.meta.env.DEV` guard, set by Vite, keeps the recorder out of a production
run:

<<< @/tests/snippets/guide/ai/send-context-minimal-app-config.ts#minimal

See [Recording and privacy](/guide/ai/recording-and-privacy) for what is
recorded and where it goes.

The two entry points are equivalent:

- open the launcher to start with an empty context, then interact with the app;
- right-click a component to start with that component already selected.

The panel contains an instruction, selected elements, and the action timeline.
The timeline is collapsed initially; use **Show** to inspect its events.
Choose **+ Select an element**, then click anywhere in the application to add a
new target without triggering its action or losing the current instruction.
The cursor changes to a crosshair while the picker is active.
**Escape** or **Cancel selection** cancels the picker. Right-clicking a component
and choosing **Add to AI context** also adds another target to the same draft.
Selected elements can be removed individually.

The two checkboxes control whether to include the action timeline and the full
page. The instruction and selected component context are always included.

## What is collected

The session combines several kinds of context:

- **Selected elements**: tag name, text, outer HTML, and optionally a selector.
- **Component information**: the host name, Craft host tags, click coordinates,
  the clicked element, and truncated host HTML.
- **Timeline**: DOM interactions, HTTP requests, router activity, primitive
  activity, and app snapshot reports. HTTP and navigation entries are linked by
  operation and correlation IDs when those services provide them.
- **App snapshots**: the reports emitted by the app snapshot registry while the
  context is being prepared.
- **DOM and CSS captures**: the selected component or the full page, including
  computed styles. These captures are optional because they can be large and
  briefly pause the page while they are collected.

The default prompt contains selected elements, component information, the
timeline summary, and app snapshots when they exist. **Include full page** adds
the page DOM and computed CSS, excluding the AI overlay itself. It can produce
a large prompt. JSON export and replay controls are kept out of this panel.

**Clear** removes the current timeline and, if recording was active, starts a
fresh clip so the next interactions form a focused reproduction. Clearing keeps
the instruction and selected targets. A stopped recording stays stopped.

The AI panel's **Copy prompt** action produces the context for an assistant.
To keep portable sessions for replay, record them with
`provideCraftDebugSessionCapture` and open them in the debug-session dashboard.

## What is masked

**Send** and **Copy prompt** replace the private texts of the page with
`[REDACTED]`, and the prompt tells the agent that some texts were withheld.

Kept, because the agent needs them to find the element:

- tags and structure, `data-craft-name`, `data-testid`, `id`, classes, roles,
  types and computed styles;
- the text of buttons, headings, field labels, tabs and menu entries, and the
  `aria-label`, `title` and `alt` of controls;
- the path of a URL, with the values of its parameters masked;
- numbers and booleans in recorded data and app snapshots.

Masked: every other text, field values, `placeholder`, `title`, `alt` and
`aria-label` outside controls, unknown attributes such as `data-*`, `srcdoc`,
typed characters, and the texts of HTTP responses, states and snapshots. Email
addresses and secrets that the built-in rules recognise are also masked inside
the kept texts. These rules do not recognise every secret, and a heading or a
button that holds a person's name is kept.

In a sensitive field, or under `data-craft-sensitive`, nothing is kept, not even
the texts of buttons and headings. Craft templates refuse `data-craft-*`
attributes in development mode, so this mark is for markup that Craft does not
render.

When your pages hold nothing private, you can send the texts and values:

```ts
provideSendContextToAi({
  recording: true,
  captureTextContent: true, // false by default
});
```

Sensitive areas and fields, email addresses and secrets stay masked.

**Preview** shows exactly what leaves: the prompt, or the whole JSON payload when
an `endpoint` is configured. **Send** and **Copy prompt** then use that content,
until you change the instruction, the options or the selected elements, or
clear the timeline.

Neither action takes a screenshot. This masking applies to what **Send** and
**Copy prompt** produce. It does not change the recording itself, so a
recorded debug session follows its own redaction rules.
A custom renderer still receives the unmasked events, and the fields added by an
event enricher are sent as they are.

## Match the application's colours

Pass partial light and dark palettes with `theme`. Each colour accepts a CSS
colour, a CSS variable reference, or a typed Craft style colour token. Unspecified
colours keep their defaults; dark values override the light palette for the
selected colour scheme. By default, the overlay follows the document's
`data-mode` attribute when present, then falls back to the browser preference.
Set `colorScheme` to `system`, `light`, or `dark` to choose explicitly. The
palette applies to the launcher, context menu, and panel.

<<< @/tests/snippets/guide/ai/send-context-webhook.spec.ts#theme

The most common keys are `bg`, `surface`, `surface-muted`, `control-bg`, `text`,
`text-muted`, `border`, `border-subtle`, `accent`, `accent-hover`, `accent-text`,
`on-accent`, and `focus`.
CSS variables can point directly to the application's existing theme, so its
colours can change without replacing this provider.

Set `launcherLabel` to change the default floating button's visible text (the
small star stays in place):

```ts
provideSendContextToAi({
  recording: false,
  launcherLabel: 'Share context',
});
```

For a different icon, layout, or behavior, provide a custom launcher component
with `provideSendContextLauncherComponent`. The `theme` palette also applies to
the built-in launcher.

## Send the context to an agent

Pass a browser-accessible webhook URL to enable the `Send` action. For example,
the endpoint can create a support ticket or forward the payload to an email
service; that server-side integration stays in your application:

<<< @/tests/snippets/guide/ai/send-context-webhook.spec.ts#configuration

The browser sends a JSON `POST` with this versioned shape:

```json
{
  "version": 1,
  "prompt": "# Instruction\nInvestigate this screen",
  "instruction": "Investigate this screen",
  "selectedElements": [],
  "events": [],
  "snapshot": [],
  "captures": {},
  "component": {
    "hostName": "OrdersPage",
    "tagList": ["component:OrdersPage#1"],
    "coords": { "x": 120, "y": 80 },
    "outerHTML": "<section>…</section>"
  }
}
```

`prompt` is generated from the instruction, the selected options, and the
structured fields. `component` is omitted when the chat was opened from the
launcher without a captured component. `captures.page` is present when **Include full page** is selected.
Unchecking **Include action timeline** removes events from both the prompt and
the structured payload. Events generated by the webhook request itself are excluded from
the context sent to that webhook.

Set `sendButtonLabel` to match the destination, such as `Send to support`.

Any `2xx` response is successful, including `200`, `202`, and `204`. Network
failures, timeouts, and non-`2xx` responses are shown in the chat. `Retry`
reuses the exact same payload. **Copy prompt** remains available after a
failed request.

The endpoint is application configuration shipped to the browser, not a
secret. It must allow the application's origin through CORS and accept JSON
`POST` requests. Put authentication and secret management in a protected
same-origin proxy or agent gateway.

## Configure the webhook

`provideSendContextToAi` currently accepts the browser-accessible `endpoint`.
Omit it to keep the experience copy-only, or pass a URL to enable sending:

<<< @/tests/snippets/guide/ai/send-context-webhook.spec.ts#endpoint-configuration

Treat that URL as public application configuration. Put authentication,
redaction, and any tenant-specific policy in a protected same-origin proxy or
agent gateway; never put credentials in the browser bundle.

## Replace the launcher

`provideSendContextToAi({ launcherLabel: 'Share context' })` changes the
default launcher text. To match the application's controls or visual language,
replace the floating launcher with `provideSendContextLauncherComponent`; the
context menu and the chat panel stay the built-in ones.

```ts
import { craftComponent, button, type Output } from '@craft-ts/component';
import { emitOutput } from '@craft-ts/core';
import {
  provideSendContextLauncherComponent,
  provideSendContextToAi,
} from '@craft-ts/ai';

const MyLauncher = craftComponent(
  'myLauncher',
  function* (inputs: { readonly onOpen: Output<() => void> }) {
    return button(
      'report',
      {
        type: 'button',
        *click() {
          yield* emitOutput(inputs.onOpen);
        },
      },
      'Report',
    );
  },
);

export const providers = [
  ...provideSendContextToAi({ recording: true }),
  provideSendContextLauncherComponent(() => MyLauncher),
];
```

## Complete integration example

An application can combine the default UI, a protected endpoint, and
application-specific data on every recorded event:

```ts
import { craftAppConfig, withProviders } from '@craft-ts/core';
import {
  provideSendContextEventEnricher,
  provideSendContextToAi,
} from '@craft-ts/ai';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...provideSendContextToAi({
      recording: true,
      endpoint: '/internal/ai/context',
    }),
    provideSendContextEventEnricher((event) => ({
      ...event,
      application: 'checkout',
    })),
  ]),
);
```

The server-side endpoint should validate `version`, authenticate the user,
apply any additional server-side redaction, and then forward either `prompt`
or the structured context to the selected agent.
