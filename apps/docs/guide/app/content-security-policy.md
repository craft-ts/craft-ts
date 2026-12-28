---
description: "The default Content Security Policy of the CraftTS server, its nonce, and Trusted Types."
---

# Content Security Policy and Trusted Types

A Content Security Policy (CSP) is a response header that tells the browser what
a page may load and run. It limits the damage of an injection the application
missed.

## The default policy

`createSecurityMiddleware` sends it with every response of `createHttpServer`.
Your domains are yours to add, per directive:

<<< @/tests/snippets/guide/app/content-security-policy/csp.spec.ts#middleware

With a server of your own, write the header yourself:

<<< @/tests/snippets/guide/app/content-security-policy/csp.spec.ts#header

Create a new nonce for each response. The styles and scripts CraftTS renders
carry it, so the policy never needs `'unsafe-inline'`.

An application served as static files has no such server: set the header where it
is hosted, without a nonce. Copy what `contentSecurityPolicy()` returns.

## Trusted Types

The default policy requires
[Trusted Types](https://developer.mozilla.org/docs/Web/API/Trusted_Types_API):
the browser then refuses a plain string written as HTML, or as the text or the
address of a script, by your code or by any library of the page.

```typescript
element.innerHTML = comment; // TypeError in the browser
```

What CraftTS writes goes through its own policies, after its checks:

| Policy             | What it writes                                                                    | Allowed by default |
| ------------------ | --------------------------------------------------------------------------------- | ------------------ |
| `craft-ts`         | HTML from `sanitizedHtml`, and the address of a `<script>` from an allowed origin | yes                |
| `craft-ts#json-ld` | The `jsonLd` of a [route head](/guide/routing/head); it accepts JSON only         | yes                |
| `craft-ts#unsafe`  | HTML from `unsafeHtml`, which is not sanitized                                    | no                 |

Nothing changes in a component that uses `sanitizedHtml`. A browser without
Trusted Types ignores both directives.

### When something is refused

The console names the directive and the policy. Add the policy to
`'trusted-types'`:

- **`unsafeHtml`**: add `'craft-ts#unsafe'`. It is left out so that raw HTML is
  a choice made in the server too, not only in a component.
- **A library that writes HTML**: add the name of its policy, such as
  `'dompurify'`. If it has none, it cannot write HTML in the page.
- **Two copies of CraftTS on one page**, such as micro-frontends: add
  `'allow-duplicates'`, since each copy creates the same policies.

A `<script>` whose text is written in a component is refused as well. Use
`jsonLd` for structured data, and a file for code.

### Turn it off

`false` removes a directive. Do it for the time a library needs to be replaced:
the rest of the policy still applies, but no longer stops a string written as
HTML.

<<< @/tests/snippets/guide/app/content-security-policy/csp.spec.ts#off

### Check it

Vite's development server sends no CSP. Open the production build in a
Chromium browser, go through the pages, and look for `TrustedHTML`,
`TrustedScript` or `TrustedScriptURL` in the console.
