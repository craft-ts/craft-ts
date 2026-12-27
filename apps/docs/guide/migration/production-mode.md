# 0.21: production builds are no longer taken for development

Up to 0.20, a browser has no `process`, and `isCraftDevMode()` read that as
development: a built app ran with the development checks, unless it set the mode
itself. From 0.21 the answer comes from `process.env.NODE_ENV`, which the bundler
replaces when it builds.

## Which mode you get

| How the app runs                                                 | 0.20        | 0.21        |
| ---------------------------------------------------------------- | ----------- | ----------- |
| `vite build`                                                     | development | production  |
| The Vite dev server, Vitest                                      | development | development |
| Another bundler building for production (it defines `NODE_ENV`)  | development | production  |
| Another bundler building for development                         | development | development |
| A browser with no bundler (import map, `<script type="module">`) | development | production  |
| Node with `NODE_ENV=production`                                  | production  | production  |
| Node with another `NODE_ENV`, or none                            | development | development |
| A runtime without `process`, on code no bundler has given a mode | development | production  |

No setting is needed in the app. With a bundler other than Vite, check that your
production build replaces `process.env.NODE_ENV`; esbuild and Rolldown, for
example, do so when they minify.

## What changes in a build that is now in production

- Writing a `data-craft-*` attribute no longer throws.
- Two components or directives with the same style scope name no longer throw.
- These warnings are no longer logged: a hydration that remounted nodes, app
  start work still pending after 10 s, a route `head` that failed, `craftField`
  on an unsupported element or on a hidden field, and a boolean bound to a style
  axis.
- Your own `isCraftDevMode()` branches now take the production side. A loop guard
  provided only in development, for example, is no longer installed.

## A schema refuses in production too

The browser keeps refusing the values your schemas refuse, as before. The
default [schema validation policy](/guide/state/schema-validation#policy-and-exceptions)
no longer depends on the mode, so this changes **on a server** running with
`NODE_ENV=production`: it used to accept those values, and now refuses them like
the browser. To accept them again, provide a policy:

```typescript
import { provideCraftSchemaValidationPolicy } from '@craft-ts/core';

provideCraftSchemaValidationPolicy(() => ({ action: 'accept' }));
```
