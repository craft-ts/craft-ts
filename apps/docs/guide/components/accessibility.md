---
description: "How types, lint rules, the renderer and tests help a CraftTS application target WCAG 2.2 level AA."
---

# Accessibility

Craft already enforces exhaustive exceptions, `asyncStateNode`, and reactive
templates. Accessibility follows the same DNA: **an illegal state doesn't
compile, an omission is an Oxlint error, the block runtime doesn't wait for
the author to remember.**

Target: **WCAG 2.2 level AA**.

## The five layers

1. **Types** — `img` and `area` require `alt` (including a decorative `''`).
   Semantic helpers (`dialog`, `fieldset`, `table`, `iframe`, `h4`–`h6`,
   `svg`…) exist so the lint applies without going through `h()`.
2. **Oxlint `craft-ts/a11y`** — accessible name, labels, ARIA, no click on a
   `div`, `button` with `type`, `h()` forbidden when a named helper exists.
3. **Block runtime** — `asyncStateNode` announces its indicators (`aria-live`,
   `aria-busy`), `catchNode` sets `role="alert"`, `deferNode` renders a keyboard
   placeholder, `CraftRouterLink` sets `aria-current="page"`.
4. **Primitives** — `heading` / `headingSection` (relative outline), `dialog`
   (native modal + focus), `liveRegion` (toasts). No **styled** button:
   `buttonControl` / `fieldControl` / `disclosureControl` inject accessibility
   props into your native elements.
5. **Tests** — `toBeAccessible()` on the template helper.

```ts
// oxlint.config.mts
import craftRules from '@craft-ts/dev-tools/oxlint-rules';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [craftRules.configs.a11y],
});
```

The rules are `error` in the preset. A disable is a documented deviation,
not the default path.

## Hyperscript templates

A Craft template is TypeScript, not an `.html` file: accessibility rules
operate on the hyperscript calls themselves — `button(...)`, `img(...)` **and**
`h('img', …)`.

```ts
img({ src: photo.url, alt: photo.title }); // decorative: alt: ''
button({ type: 'button' }, 'Save');
a({ href: '/tasks' }, 'Tasks');
label({ htmlFor: 'email' }, 'Email');
input({ id: 'email', type: 'email' });
```

`h('button')` when a named helper exists is an error
(`prefer-named-html-helpers`): it's a bypass of the types.

## Labels and labelable controls

A `label` names a **labelable element** — the HTML Standard list:
`button`, `input` (except `type: 'hidden'`), `meter`, `output`, `progress`,
`select`, `textarea`. `label-has-associated-control` accepts a label that wraps
one of them or whose `htmlFor` matches its `id`; `control-has-accessible-name`
then takes the control's name from that label's text (static text, an i18n
`t(...)` call, or a dynamic child).

A switch is the usual case: the WAI-ARIA "Switch" pattern is a native
`button` with `role: 'switch'`, and its wrapping label names it.

```ts
// ❌ craft-ts/label-has-associated-control: a div is not labelable, even with
//    role=switch, so the label names nothing and the switch has no name.
label([
  span('Dark mode'),
  div({ role: 'switch', 'aria-checked': 'false', tabIndex: 0 }),
]);

// ❌ craft-ts/control-has-accessible-name: no text, no aria-label, no label.
button({ type: 'button', role: 'switch', 'aria-checked': 'false' });

// ✅ the wrapping label associates the button and gives it its name.
label([
  span('Dark mode'),
  button({ type: 'button', role: 'switch', 'aria-checked': 'false' }),
]);

// ✅ or associate it explicitly by id (same file).
label({ htmlFor: 'dark-mode' }, 'Dark mode');
button({
  id: 'dark-mode',
  type: 'button',
  role: 'switch',
  'aria-checked': 'false',
});
```

The fix is manual (no `oxlint --fix`): replace the role-only element with the
native labelable element, or give the label text. Following HTML, a label
without `htmlFor` labels only its **first** labelable descendant, and a
hidden input is never labelled. An `htmlFor` whose id is not declared
statically in the file (spread props, another component) gets the benefit of
the doubt; one pointing at a non-labelable element of the file is reported. A
`customElement('x-tag', …)` is not treated as
labelable: form association (`static formAssociated = true`) is declared on
the element class, which a per-file lint rule cannot see — name such an
element with `aria-label` or `aria-labelledby`.

## Heading outline

An `h3` inside a Card is a classic false positive: sometimes under an `h1`,
sometimes under an `h2`. The title doesn't choose its rank. **The parent
supplies it.**

```ts
heading('Task list');

headingSection([
  heading('Detail'),
  TaskCard(), // the internal heading() becomes hN+1
]);
```

The snippet above is the core of the API. The skip-link and `main` belong to
the application shell:

- `heading()` reads the current level (1–6) and renders `h1`…`h6`.
- `headingSection(...)` increments by one for the subtree — comment
  fragments, no DOM wrapper, like `ifNode`.
- `headingRoot(...)` resets to `h1` (dialog, explicit reset). A `dialog` also
  sets its own outline root (the dialog title = level 1 **inside** the
  dialog). SFCs loaded via `loadComponent` stay on `heading()`.
- `h1()`…`h6()` remain for raw HTML. The `prefer-relative-heading` rule
  forbids them inside a `craftComponent` (outside specs).

A reusable component exposes `heading()` without a local `headingSection`:
the need for an outline **bubbles up** to the parent. Calling this component
outside a `headingSection` **doesn't compile** (same DNA as `pendingNode`).

Any SFC mounted via `loadComponent` / `loadCraftComponent` calls `heading()` —
not `headingRoot()`. The rank (h1 vs h2+) comes from the parent:

- **Page** (sibling under the shell): `heading()` is the h1.
- **Layout** (SFC with `CraftRouterOutlet`): `heading()` +
  `headingSection([…, CraftRouterOutlet()])` so the child inherits h2+.
- **Shell** (`App`): `skipLink` + `main` + `CraftRouterOutlet`, **without**
  `heading()` above the outlet. Otherwise two h1s, or children stuck at the
  same level as the chrome's title.

`require-route-heading-outline` reads the lazy target.
`require-outlet-heading-section` distinguishes layout from shell. The types
don't connect the outlet to the routed child.

```ts
// Shell — no heading() above the outlet
skipLink('main', 'Skip to content');
main({ id: 'main', tabIndex: -1 }, CraftRouterOutlet());

// Layout — title + outlet inside headingSection
heading('Team');
headingSection([CraftRouterOutlet()]);

// Page (loadComponent) — heading() only; h1 or h2+ depending on the parent
heading('Task list');
headingSection([
  heading('Detail'),
  TaskCard(),
]);
```

## Blocks

`pendingNode` detaches the source from the document while loading (the
nodes stay mounted, they aren't CSS `hidden`). The `asyncStateNode` indicator is wrapped in
`aria-live="polite"` `aria-atomic="true"` `aria-busy="true"`. On reload, the
source stays visible; `aria-busy` signals the refresh. Focus in the source is
restored when it resumes.

With smart loading (`provideAsyncTimings`, defaults `after: 300`, `minimum: 400`,
`slow: 3000` ms) only the _displayed_ indicator is delayed: the live region is
`aria-busy="true"` from the start of the request, empty until the indicator
shows, and `status()` / `isLoading()` stay immediate. Server rendering and
hydration have no timer. The box that holds a feedback in flight carries
`data-craft-async-slot`; the `asyncSlot` of the container decides what it takes
from the layout, never what is announced. `asyncPhase` on an element only paints
(`data-async-phase`), so it is a visual cue on top of `aria-busy`, not a
substitute for it. `noFeedback('reason')` shows and announces nothing: the
reason is the justification to review.

`catchNode` wraps the error message in `role="alert"` if the fallback isn't
already a live region.

`deferNode` sets `aria-busy` while loading. An `interaction` trigger on a
placeholder that isn't already a control gets `role="button"` and
`tabIndex="0"`, and only fires on keyboard via Enter / Space.

## Dialog and live region

```ts
dialog(
  { labelledBy: 'title', open: true, onClose },
  [heading({ id: 'title' }, 'Confirm'), button({ type: 'button', click: onClose }, 'Close')],
);

liveRegion({ politeness: 'polite' }, function* () {
  return (yield* copied()) ? 'Copied' : '';
});
```

`dialog` relies on the native `<dialog>` (`showModal`, Escape, `aria-modal`).
`liveRegion` is a `<span role="status">` (or `alert` if `assertive`).

## Control helpers (props to merge)

The helpers are renderless: they supply the attributes to merge onto your own
HTML elements, without imposing a visual widget.

```ts
const email = fieldControl('email');
label(email.label, 'Email');
input({ ...email.input, type: 'email' });
p(email.description, 'We never share your email.');

const faq = disclosureControl('faq-1', isOpen);
button({ ...faq.button, click: toggle }, 'What is Craft?');
div(faq.panel, '…');

button(buttonControl({ disabled: isSaving, keepFocusable: true }), 'Save');
```

A closed panel gets `hidden` and `aria-hidden`, so no focus stays inside it.
`keepFocusable` sets `aria-disabled` without `disabled`: the click isn't cut
off, the author must no-op the handler.

The states are also exposed as `data-*`, which allows a simple CSS
convention independent of the component:

```css
button[data-disabled] { opacity: 0.5; }
input[data-invalid] { border-color: var(--danger); }
button[data-open] { font-weight: 600; }
```

A live region must be mounted from the very first render: never condition
its node on the message. This lets the screen reader subscribe to it before
any event happens.

```ts
// correct — region exists at first paint
liveRegion({ label: 'Notifications' }, function* () {
  return (yield* copied()) ? 'Copied' : '';
});

// incorrect — SR never subscribes
ifNode(copied, () => liveRegion('Copied'));
```

## Navigation

`provideCraftRouter` registers `CraftTitleStrategy`: the route's `title` is
written via `BrowserDocument.setTitle`.

`withA11yNavigationFocus()` (opt-in, passed to `provideCraftRouter`) moves
focus to `#main` / `<main>` after each internal navigation — not on first
load, the skip-link handles that.

`skipLink('main', 'Skip to content')` at the top of the shell, with
`main({ id: 'main', tabIndex: -1 }, …)`.

To sync the document's language and direction from a generator:

```ts
yield* BrowserDocument.setLang('en');
yield* BrowserDocument.setDir('ltr');
```

`clickFocus` sets focus before running the handler, useful for controls that
open a search or a dialog:

```ts
button({
  type: 'button',
  click: clickFocus('#search-warmup', openSearch),
}, 'Search');
```

## Tests

```ts
const { getByRole, getByLabel, toBeAccessible } =
  await setupCraftComponentTemplateTest(
    Page,
    { context },
  );
await toBeAccessible();
getByRole('button', { name: 'Save' });
getByLabel('Email');
```

`assertAccessible` / `toBeAccessible()` cover the structural checks (alt,
accessible name, tabindex, iframe title). Real contrast and the rest of
WCAG 2.2 AA remain a job for axe / AccessLint in application CI.

## CSS

The focus ring and the reduced-motion branch are laid once for the whole
document by the `craft.base` layer of [`@craft-ts/style`](/guide/style/foundation),
so a component has nothing to prove. Contrast goes through tokens and the
[static contrast analysis](/guide/style/contrast), not a second CSS linter.
