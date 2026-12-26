# @craft-ts/ai

AI tooling for CraftTS applications: record what a running application does,
hand that context to an AI agent, and replay or resume a recorded debug
session.

It is a separate package so that `@craft-ts/core` and `@craft-ts/component`
never load the recorder, the overlay or the replay engine: an application pays
for them only when it imports `@craft-ts/ai`, usually in development builds.

## Installation

```bash
npm install @craft-ts/core @craft-ts/component @craft-ts/ai
```

## Send the application context to an agent

`provideSendContextToAi` adds a launcher and a context inspector to the page.
It records DOM events, HTTP calls, navigations and primitive states, then lets
the developer copy the context or post it to a webhook.

```ts
import { craftAppConfig, withProviders } from '@craft-ts/core';
import { provideSendContextToAi } from '@craft-ts/ai';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...provideSendContextToAi({
      recording: true,
      endpoint: '/internal/ai/context',
    }),
  ]),
);
```

The private texts and values of the page are replaced by `[REDACTED]` in what is
copied or sent. Set `captureTextContent: true` to send them; sensitive areas,
email addresses and secrets stay masked.

## Record, replay and resume debug sessions

- `provideCraftDebugSessionCapture()` records a session without the overlay.
- `provideCraftDebugReplayBridge()` lets the debug-session dashboard replay a
  recording in the application.
- `provideCraftGuidedResume()` and `provideCraftGuidedResumeChat()` resume a
  recorded session in the live application with an agent.

The overlay's position is a style token of `@craft-ts/ai/style`:

```ts no-check
import { craftAiLauncherPosition } from '@craft-ts/ai/style';
```

See the [AI guide](https://craft-ts.github.io/craft/guide/ai/) for the full
workflow.
