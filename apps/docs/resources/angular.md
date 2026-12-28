---
description: When to choose Angular and when to choose CraftTS, compared line by line with official sources, with the same three cases written in both.
---

# CraftTS and Angular

Compared on 28 December 2026: Angular 22.3.4 and CraftTS 0.21.0. This page is
written by the CraftTS project. CraftTS is not an Angular library: it replaces
the framework.

## Choose Angular if…

- you need a stable API with a published support calendar;
- you want ready-made accessible components;
- your translators work with XLIFF or XMB files;
- you need parts of a server-rendered page to hydrate later;
- you want a debugging extension you can install from a browser store;
- you rely on the number of libraries, answers and people who already know it.

## Choose CraftTS if…

- you accept a [pre-1.0 framework with one main maintainer](/resources/status);
- you want a route with a missing provider to fail the type check;
- you want the failures of a load or a write typed by code, and each one
  answered by the page;
- you want components, state, services and routes written as TypeScript
  functions, without templates or decorators.

## Line by line

| Topic              | Angular                                                          | CraftTS                                                                                         | Angular source                                                             |
| ------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Support            | A major version a year, supported for 24 months                  | Pre-1.0, no long-term support policy                                                            | [Releases](https://angular.dev/reference/releases)                         |
| Missing provider   | `NG0201` when the application runs                               | Type error on a route that has its [proof](/resources/status#what-the-compiler-checks-and-when) | [NG0201](https://angular.dev/errors/NG0201)                                |
| Load failures      | `resource` exposes an `error` signal, typed `Error \| undefined` | A union of codes, checked for completeness where it is displayed                                | [resource](https://angular.dev/guide/signals/resource)                     |
| Forms              | Signal Forms, stable since 22.0                                  | A form derived from a `state`                                                                   | [form](https://angular.dev/api/forms/signals/form)                         |
| Views              | Templates, type-checked                                          | TypeScript functions; [some wrong HTML attributes compile](/resources/status#known-limits)      | [Template type checking](https://angular.dev/tools/cli/template-typecheck) |
| Hydration          | Incremental: parts of a page can hydrate later                   | [Full page only](/guide/advanced/ssr-hydration#current-scope)                                   | [Incremental hydration](https://angular.dev/guide/incremental-hydration)   |
| Accessible widgets | Angular Aria, Material and CDK                                   | [`@craft-ts/ui`](/guide/style/ui), with fewer components: no data table, no date picker         | [Angular Aria](https://angular.dev/guide/aria/overview)                    |
| Translation files  | Extraction to XLIFF, XMB, ARB or JSON                            | [Catalogues are TypeScript](/guide/i18n/catalog); no export to XLIFF                            | [Translation files](https://angular.dev/guide/i18n/translation-files)      |
| DevTools           | Published for Chrome and Firefox, can edit component state       | [Built from source, read only](/guide/advanced/devtools-extension)                              | [DevTools](https://angular.dev/tools/devtools)                             |
| Security           | A security guide: sanitization, CSP, Trusted Types               | [CSP and Trusted Types](/guide/app/content-security-policy); no general security guide          | [Security](https://angular.dev/best-practices/security)                    |

## A service nobody provides

In CraftTS, a page reads a service and provides it:

<<< @/tests/snippets/home/cart-page.ts#home-cart

Remove `provideCart()`. The route that shows `CartPage` no longer type-checks:

```text
Type '["Missing provider for the cart service in component: cart. Fix: withProviders(() => [provideCart()])"]'
does not satisfy the constraint 'true'.
```

The same omission in Angular:

```ts
import { Component, inject, Service, signal } from '@angular/core';

@Service({ autoProvided: false })
export class Cart {
  readonly quantity = signal(1);
}

@Component({
  selector: 'app-cart',
  template: '<p>{{ cart.quantity() }} items</p>',
})
export class CartPage {
  readonly cart = inject(Cart); // no `providers` entry for Cart
}
```

`ngc` accepts it with `strictTemplates`. Starting the application logs:

```text
NG0201: No provider found for `_Cart`. Source: Environment Injector.
```

A plain `@Service()` is provided in the root injector, so most Angular services
cannot be forgotten. The case appears with `autoProvided: false`, the option for
a service scoped to a route or a component.
([Services](https://angular.dev/guide/di/creating-and-using-services))

## A load that can fail

In CraftTS, the loader returns its failure with a code, and the view answers
each code. A code left without an answer does not compile.

<<< @/tests/snippets/guide/components/async-state-node.spec.ts#async-state-node

In Angular, `resource` reports a failed load through `error` and `status`. The
type does not say which failures can happen:

```ts
import { Component, resource, signal } from '@angular/core';

type User = { id: number; name: string };

declare function loadUsers(name: string, signal: AbortSignal): Promise<User[]>;

@Component({
  selector: 'app-users',
  template: `
    @if (users.isLoading()) {
      <p>Loading…</p>
    }
    @if (users.error(); as error) {
      <p>{{ error.message }}</p>
    }
    @if (users.hasValue()) {
      <ul>
        @for (user of users.value(); track user.id) {
          <li>{{ user.name }}</li>
        }
      </ul>
    }
  `,
})
export class Users {
  readonly search = signal('Ada');
  readonly users = resource({
    params: () => this.search(),
    loader: ({ params, abortSignal }) => loadUsers(params, abortSignal),
  });
}
```

`resource` cancels the load in flight when its `params` change.

## A form

In CraftTS, the form, its validators and its submission derive from a `state`:

<<< @/tests/snippets/guide/forms/context-first/examples.spec.ts#creation-form

In Angular, Signal Forms derive the form from a signal:

```ts
import { Component, signal } from '@angular/core';
import {
  email,
  form,
  FormField,
  min,
  required,
} from '@angular/forms/signals';

@Component({
  selector: 'app-signup',
  imports: [FormField],
  template: `
    <input type="text" [formField]="userForm.name" />
    <input type="email" [formField]="userForm.email" />
    <input type="number" [formField]="userForm.age" />
  `,
})
export class Signup {
  readonly user = signal({ name: '', email: '', age: 0 });
  readonly userForm = form(this.user, (path) => {
    required(path.name);
    required(path.email);
    email(path.email);
    min(path.age, 18);
  });
}
```

## Performance

CraftTS has not been measured against Angular. The
[benchmarks](/resources/benchmarks) compare it with other frameworks and say how
they were run.
