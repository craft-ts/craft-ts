/**
 * The axes the platform defines, shipped closed.
 *
 * Property access only — `scrollState.stuck.blockEnd`, never
 * `scrollState.stuck('block-end')`. A typo is
 * `Property 'blockEndd' does not exist`, and not a container query the browser
 * parses, ignores, and never mentions again.
 *
 * `descendant.*` is the **only** door to `:has()`. Free-form `:has()` reaches
 * across a component boundary, so a component's visual states would depend on
 * markup it does not own — which is exactly the thing the matrix cannot model.
 * The combinators that stay inside a component (`+`, `~`, `:nth-child`) are not
 * restricted; `no-free-has` enforces the rest.
 */
import type { PaintOnly } from './paint.ts';
import { axisPoint, type AxisPoint, type Driver } from './types.ts';

const media = (
  axis: string,
  name: string,
  feature: Extract<Driver, { kind: 'emulateMedia' }>['feature'],
  value: string,
) =>
  axisPoint(axis, name, `@media (${feature}: ${value})`, {
    kind: 'emulateMedia',
    feature,
    value,
  });

/**
 * The user's preferred colour scheme.
 *
 * Named `scheme` and not `colorScheme`, which the generated table already uses
 * for the `color-scheme` **property** — a different thing: the property tells
 * the UA which schemes the page supports, the axis asks which one the user
 * wants. Fourth collision settled the same way as `px`, `color` and
 * `minInlineSize`; here the shorter distinct name reads better than a namespace.
 *
 * `base` is implicit on every axis: it is the absence of a condition. There is
 * therefore no `scheme.light` — writing light styles unconditionally and
 * overriding them in dark is the one spelling.
 */
export const scheme = {
  dark: media('scheme', 'dark', 'prefers-color-scheme', 'dark') as AxisPoint<
    'scheme',
    'dark'
  >,
} as const;

export const motion = {
  reduced: media(
    'motion',
    'reduced',
    'prefers-reduced-motion',
    'reduce',
  ) as AxisPoint<'motion', 'reduced'>,
} as const;

export const forcedColors = {
  active: media(
    'forcedColors',
    'active',
    'forced-colors',
    'active',
  ) as AxisPoint<'forcedColors', 'active'>,
} as const;

export const contrast = {
  more: media('contrast', 'more', 'prefers-contrast', 'more') as AxisPoint<
    'contrast',
    'more'
  >,
} as const;

// ─── scroll state ───────────────────────────────────────────────────────────
// `@container scroll-state(...)`. Reading it requires a
// `container-type: scroll-state` ancestor, which only `provides(containerType.scrollState)`
// can lay down — so a sheet cannot query a state nobody made queryable.

const scrollStatePoint = (
  group: 'stuck' | 'snapped' | 'scrollable',
  name: string,
  value: string,
  to: 'start' | 'end' | 'snap',
) =>
  axisPoint(
    `scrollState.${group}`,
    name,
    `@container scroll-state(${group}: ${value})`,
    { kind: 'scroll', to },
  );

/**
 * The three groups are separate axes, not one.
 *
 * An element can be stuck *and* snapped at the same time, so folding them into
 * a single axis would make the matrix claim combinations are impossible when
 * they are not. Within one group the points are mutually exclusive, which is
 * what the reduction in wave 5 would rely on.
 */
export const scrollState = {
  stuck: {
    none: scrollStatePoint('stuck', 'none', 'none', 'start'),
    blockStart: scrollStatePoint('stuck', 'blockStart', 'block-start', 'start'),
    blockEnd: scrollStatePoint('stuck', 'blockEnd', 'block-end', 'end'),
    inlineStart: scrollStatePoint(
      'stuck',
      'inlineStart',
      'inline-start',
      'start',
    ),
    inlineEnd: scrollStatePoint('stuck', 'inlineEnd', 'inline-end', 'end'),
  },
  snapped: {
    none: scrollStatePoint('snapped', 'none', 'none', 'start'),
    block: scrollStatePoint('snapped', 'block', 'block', 'snap'),
    inline: scrollStatePoint('snapped', 'inline', 'inline', 'snap'),
    both: scrollStatePoint('snapped', 'both', 'both', 'snap'),
  },
  scrollable: {
    none: scrollStatePoint('scrollable', 'none', 'none', 'start'),
    blockStart: scrollStatePoint(
      'scrollable',
      'blockStart',
      'block-start',
      'end',
    ),
    blockEnd: scrollStatePoint('scrollable', 'blockEnd', 'block-end', 'start'),
    inlineStart: scrollStatePoint(
      'scrollable',
      'inlineStart',
      'inline-start',
      'end',
    ),
    inlineEnd: scrollStatePoint(
      'scrollable',
      'inlineEnd',
      'inline-end',
      'start',
    ),
  },
} as const;

// ─── descendant state ───────────────────────────────────────────────────────

const descendantPoint = (
  name: string,
  selector: string,
  state: Extract<Driver, { kind: 'descendantState' }>['state'],
) =>
  axisPoint(`descendant.${name}`, 'present', `&:has(${selector})`, {
    kind: 'descendantState',
    state,
  });

/**
 * The only entry point to `:has()`.
 *
 * Each entry is its own axis with a single point, because "a descendant is
 * invalid" and "a descendant has focus" are independent — one axis with three
 * points would say they exclude each other.
 */
export const descendant = {
  userInvalid: descendantPoint('userInvalid', ':user-invalid', 'user-invalid'),
  focusVisible: descendantPoint(
    'focusVisible',
    ':focus-visible',
    'focus-visible',
  ),
  checked: descendantPoint('checked', ':checked', 'checked'),
} as const;

// ─── interaction ────────────────────────────────────────────────────────────

/**
 * `:hover`, as an axis rather than as a selector.
 *
 * A `&:hover` written by hand is invisible to everything downstream: it is not
 * in a class's variant contract, so the matrix never captures it, and the
 * static contrast solver never crosses the colours it writes with the text
 * that sits on them. Which is how a warning button ends up readable at rest
 * and not readable under the pointer — the one state nobody screenshots.
 *
 * `active` and not `hovered`: the point names the state of the axis, the way
 * `descendant.checked` is `present`. There is no `interaction.hover.none`, for
 * the same reason there is no `scheme.light` — the absence of a condition is
 * `base`, and it is implicit on every axis.
 *
 * `focusVisible` is separate from `focus`: the browser's keyboard-modality
 * heuristic cannot be reproduced by calling `.focus()` from a page script.
 */
export const interaction = {
  hover: axisPoint('interaction.hover', 'active', '&:hover', {
    kind: 'selfState',
    state: 'hover',
  }) as AxisPoint<'interaction.hover', 'active'>,
  /**
   * `:focus` on the element itself — for what must *appear* on focus (a skip
   * link), not for the focus ring: the ring is the foundation's, on every
   * `:focus-visible`, and a component does not redraw it.
   */
  focus: axisPoint('interaction.focus', 'active', '&:focus', {
    kind: 'selfState',
    state: 'focus',
  }) as AxisPoint<'interaction.focus', 'active'>,
  /** Keyboard-visible focus; the attestation harness must use keyboard input. */
  focusVisible: axisPoint(
    'interaction.focusVisible',
    'active',
    '&:focus-visible',
    { kind: 'selfState', state: 'focus-visible' },
  ) as AxisPoint<'interaction.focusVisible', 'active'>,
  /** `:active` — pressed. Reached by holding a real pointer down. */
  active: axisPoint('interaction.active', 'active', '&:active', {
    kind: 'selfState',
    state: 'active',
  }) as AxisPoint<'interaction.active', 'active'>,
  /**
   * `:disabled` — a form control that cannot be used. Reached by setting the
   * attribute, which is exactly what produces the pseudo-class.
   */
  disabled: axisPoint('interaction.disabled', 'active', '&:disabled', {
    kind: 'setAttribute',
    name: 'disabled',
    value: '',
  }) as AxisPoint<'interaction.disabled', 'active'>,
  /**
   * `:indeterminate` — the "some, not all" checkbox. It is a DOM property, so
   * the template writes it with `input({ indeterminate })`.
   */
  indeterminate: axisPoint(
    'interaction.indeterminate',
    'active',
    '&:indeterminate',
    { kind: 'setProperty', name: 'indeterminate', value: true },
  ) as AxisPoint<'interaction.indeterminate', 'active'>,
} as const;

// ─── disclosure ──────────────────────────────────────────────────────────────

/** `[open]` on the element itself: `details` and `dialog`. */
export const disclosure = {
  open: axisPoint('disclosure.open', 'active', '&[open]', {
    kind: 'setAttribute',
    name: 'open',
    value: '',
  }) as AxisPoint<'disclosure.open', 'active'>,
} as const;

// ─── current item ────────────────────────────────────────────────────────────

/**
 * `aria-current`, as an axis — the one attribute a sheet may read that it did
 * not define itself.
 *
 * The router sets `aria-current="page"` on the link to the active route; a
 * `data-*` state axis would have to be set a second time by hand, and the two
 * would drift. Reading the ARIA attribute keeps one source of truth, and it is
 * the attribute assistive technology announces, so the highlighted link is the
 * announced one by construction.
 */
export const ariaCurrent = {
  page: axisPoint('ariaCurrent', 'page', "&[aria-current='page']", {
    kind: 'setAttribute',
    name: 'aria-current',
    value: 'page',
  }) as AxisPoint<'ariaCurrent', 'page'>,
  /** `aria-current="true"` — the current item of a list that is not a page. */
  true: axisPoint('ariaCurrent', 'true', "&[aria-current='true']", {
    kind: 'setAttribute',
    name: 'aria-current',
    value: 'true',
  }) as AxisPoint<'ariaCurrent', 'true'>,
} as const;

/**
 * `aria-pressed="true"` — a toggle button that is on. Same reasoning as
 * `ariaCurrent`: the attribute a screen reader announces is the one the sheet
 * reads, so the pressed look and the pressed state cannot disagree.
 */
export const ariaPressed = {
  pressed: axisPoint('ariaPressed', 'pressed', "&[aria-pressed='true']", {
    kind: 'setAttribute',
    name: 'aria-pressed',
    value: 'true',
  }) as AxisPoint<'ariaPressed', 'pressed'>,
} as const;

/**
 * `aria-invalid="true"` — a field whose value was refused. Same reasoning as
 * `ariaCurrent`: the error look follows the state a screen reader announces.
 */
export const ariaInvalid = {
  true: axisPoint('ariaInvalid', 'true', "&[aria-invalid='true']", {
    kind: 'setAttribute',
    name: 'aria-invalid',
    value: 'true',
  }) as AxisPoint<'ariaInvalid', 'true'>,
} as const;

/** `aria-checked="true"` — the checked state of a checkable widget. */
export const ariaChecked = {
  checked: axisPoint('ariaChecked', 'checked', "&[aria-checked='true']", {
    kind: 'setAttribute',
    name: 'aria-checked',
    value: 'true',
  }) as AxisPoint<'ariaChecked', 'checked'>,
} as const;

/** `aria-selected="true"` — the active option in a composite widget. */
export const ariaSelected = {
  selected: axisPoint('ariaSelected', 'selected', "&[aria-selected='true']", {
    kind: 'setAttribute',
    name: 'aria-selected',
    value: 'true',
  }) as AxisPoint<'ariaSelected', 'selected'>,
} as const;

// ─── async activity ──────────────────────────────────────────────────────────

/**
 * The states `data-async-phase` can hold. They are the `CraftResourceStatus` of
 * `@craft-ts/core`, restated here so this package stays usable without the
 * renderer; `async-phase.spec.ts` in `@craft-ts/component` keeps both in step.
 */
export const ASYNC_PHASES = [
  'idle',
  'loading',
  'reloading',
  'resolved',
  'local',
  'exception',
] as const;

export type AsyncPhaseName = (typeof ASYNC_PHASES)[number];

/**
 * The phase of the async resource(s) an element is bound to, as an axis.
 *
 * ```ts
 * const price = craftStyles('price', {
 *   root: [
 *     ...transitions([prop.opacity], { duration: unit.ms(160) }),
 *     when(asyncPhase.reloading, [opacity(num(0.55))]),
 *   ],
 * });
 * // …and in the template: div({ class: price.root, asyncPhase: quote }, …)
 * ```
 *
 * It is a **state** axis — the renderer writes `data-async-phase` on the
 * element, so the states are mutually exclusive by construction and the
 * animation is pure CSS: no DOM write per frame.
 *
 * Styling `asyncPhase.loading` / `asyncPhase.reloading` is also what lets the
 * element answer the matching obligation of the resource it is bound to: the
 * class is the UX decision, and the type checker reads it there. A sheet that
 * does not style the state leaves the usual `ERROR_async_source_*` in place.
 *
 * **It only paints.** The state flips while a request is in flight, so what it
 * styles must not move the page: `when(asyncPhase.*, [...])` accepts opacity,
 * colours, backgrounds, transforms, filters, outlines, shadows, cursor,
 * visibility and the like — and refuses a size, a margin, `display`,
 * `position`, a font size… with a compile error (and a throw at registration).
 * Room for an indicator is reserved by an `asyncSlot`, not by this axis;
 * `shiftsLayout(reason, ...)` is the explicit way out.
 *
 * Motion needs no extra branch: the foundation collapses every animation and
 * transition under `motion.reduced`, so only the **static** declarations
 * (opacity, colour, outline…) remain — the feedback survives, the movement
 * does not.
 */
const asyncPhaseStates = Object.fromEntries(
  ASYNC_PHASES.map((state) => [
    state,
    axisPoint(
      'asyncPhase',
      state,
      `&[data-async-phase='${state}']`,
      { kind: 'setAttribute', name: 'data-async-phase', value: state },
      { paintOnly: true },
    ),
  ]),
) as {
  readonly [State in AsyncPhaseName]: AxisPoint<'asyncPhase', State> &
    PaintOnly;
};

/** The attribute the renderer writes while a shown loading has become slow. */
export const ASYNC_SLOW_ATTRIBUTE = 'data-async-slow';

/**
 * The **slow** tier of an async phase: the element is still `loading` or
 * `reloading` — styled by those points as ever — and has been for longer than
 * `provideAsyncTimings({ slow })`. It is a tier laid over the phase, not a
 * phase of its own, so `when(asyncPhase.slow, …)` adds to what the phase paints
 * (`data-async-slow` is present next to `data-async-phase`). Paint-only, like
 * the rest of the axis. The renderer flips an attribute and nothing else: any
 * movement is a CSS transition.
 */
const asyncPhaseSlow = axisPoint(
  'asyncPhaseSlow',
  'slow',
  `&[${ASYNC_SLOW_ATTRIBUTE}]`,
  { kind: 'setAttribute', name: ASYNC_SLOW_ATTRIBUTE, value: '' },
  { paintOnly: true },
) as AxisPoint<'asyncPhaseSlow', 'slow'> & PaintOnly;

export const asyncPhase = {
  ...asyncPhaseStates,
  slow: asyncPhaseSlow,
} as typeof asyncPhaseStates & { readonly slow: typeof asyncPhaseSlow };

/** Every standard point, for the specs that assert each one has a driver. */
export const STANDARD_AXES = [
  ...Object.values(scheme),
  ...Object.values(motion),
  ...Object.values(forcedColors),
  ...Object.values(contrast),
  ...Object.values(scrollState.stuck),
  ...Object.values(scrollState.snapped),
  ...Object.values(scrollState.scrollable),
  ...Object.values(descendant),
  ...Object.values(interaction),
  ...Object.values(disclosure),
  ...Object.values(ariaCurrent),
  ...Object.values(ariaPressed),
  ...Object.values(ariaInvalid),
  ...Object.values(ariaChecked),
  ...Object.values(ariaSelected),
  ...Object.values(asyncPhase),
] as const;
