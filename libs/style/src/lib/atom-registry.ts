/**
 * The atoms registered so far, and what the run time reads from them.
 *
 * Apart from `styles.ts` on purpose: the renderer and the replay tools need
 * these answers, not the style engine. This module must therefore import no
 * value from `styles.ts` or `css-vars.ts` — types only.
 */
import { prebuiltAsyncSlots } from './prebuilt-async-slots.ts';
import { prebuiltSelfStates } from './prebuilt-self-states.ts';
import type { AtomicRule } from './styles.ts';

/** Attributes used by replay to activate transient interaction styles visually. */
export const CRAFT_REPLAY_STATE_ATTRIBUTES = {
  hover: 'data-craft-replay-hover',
  focus: 'data-craft-replay-focus',
  focusVisible: 'data-craft-replay-focus-visible',
  active: 'data-craft-replay-active',
} as const;

/** How a container's `asyncSlot` strategy seats the feedback it holds. */
export type AsyncSlotPlacement = 'over' | 'replace';

export type SelfState = 'hover' | 'focus' | 'active';

const atoms = new Map<string, AtomicRule>();

// Both caches are dropped on every change to the registry. Comparing sizes is
// not enough: a reset followed by as many additions leaves the size unchanged.
const selfStateClassNames = new Map<SelfState, ReadonlySet<string>>();
let slotPlacements: ReadonlyMap<string, AsyncSlotPlacement> | undefined;
let attributeValues: ReadonlyMap<string, ReadonlySet<string>> | undefined;

const dropCaches = (): void => {
  selfStateClassNames.clear();
  slotPlacements = undefined;
  attributeValues = undefined;
};

/** A class already registered keeps its first rule. */
export const registerAtom = (rule: AtomicRule): void => {
  if (atoms.has(rule.className)) return;
  atoms.set(rule.className, rule);
  dropCaches();
};

export const atomRules = (): readonly AtomicRule[] => [...atoms.values()];

/** The prebuilt tables stay: they are part of the build, not of the registry. */
export const resetAtomRegistry = (): void => {
  atoms.clear();
  dropCaches();
};

/** `'over'` wins over `'replace'`, whatever order the two are met in. */
const seat = (
  placements: Map<string, AsyncSlotPlacement>,
  className: string,
  placement: AsyncSlotPlacement,
): void => {
  if (placement === 'over' || !placements.has(className)) {
    placements.set(className, placement);
  }
};

/**
 * Which of these atoms seat a feedback, and how. Shared by the reader below and
 * by the build plugin, which fills the prebuilt table with it.
 */
export const asyncSlotPlacementsOfAtoms = (
  rules: Iterable<AtomicRule>,
): Map<string, AsyncSlotPlacement> => {
  const placements = new Map<string, AsyncSlotPlacement>();
  for (const atom of rules) {
    if (
      atom.property === '--craft-slot-position' &&
      atom.value === 'absolute'
    ) {
      seat(placements, atom.className, 'over');
    } else if (atom.property === '--craft-slot-display') {
      seat(placements, atom.className, 'replace');
    }
  }
  return placements;
};

/** Which of these atoms are conditioned on that state. Shared like the above. */
export const selfStateClassesOfAtoms = (
  rules: Iterable<AtomicRule>,
  state: SelfState,
): Set<string> => {
  const names = new Set<string>();
  for (const atom of rules) {
    if (
      atom.conditions.some(
        (point) =>
          point.driver.kind === 'selfState' && point.driver.state === state,
      )
    )
      names.add(atom.className);
  }
  return names;
};

/**
 * Atomic classes whose CSS is conditioned on a state of the element itself.
 * The style registry is filled as style modules load, so the cached result is
 * invalidated whenever a new atom is registered.
 */
export function ɵcraftStyleClassesForSelfState(
  state: 'hover' | 'focus' | 'active',
): ReadonlySet<string> {
  const cached = selfStateClassNames.get(state);
  if (cached) return cached;
  const names = selfStateClassesOfAtoms(atoms.values(), state);
  for (const name of prebuiltSelfStates[state]) names.add(name);
  selfStateClassNames.set(state, names);
  return names;
}

/**
 * What the `asyncSlot` an element wears says about its feedback: **`'over'`**
 * for `asyncSlot.overlay` (the data stays under the indicator), **`'replace'`**
 * for `stack`, `reserved` and `shift` (the indicator stands in for the data),
 * `undefined` when the class carries no slot. Read from the atoms the slot
 * wrote — the renderer needs no CSS, so it answers on the server too.
 */
export function ɵasyncSlotPlacementOfClass(
  className: string,
): AsyncSlotPlacement | undefined {
  if (!slotPlacements) {
    const placements = asyncSlotPlacementsOfAtoms(atoms.values());
    for (const [name, placement] of prebuiltAsyncSlots) {
      seat(placements, name, placement);
    }
    slotPlacements = placements;
  }
  let placement: AsyncSlotPlacement | undefined;
  for (const token of className.split(' ')) {
    const found = slotPlacements.get(token);
    if (found === 'over') return 'over';
    if (found) placement = found;
  }
  return placement;
}

/**
 * The values the sheets' axes open on for an attribute, by its lowercase name,
 * as HTML matches it. The renderer asks in development, to report a binding
 * that can never match.
 */
export function ɵstyleValuesOfAttribute(
  attribute: string,
): ReadonlySet<string> | undefined {
  if (!attributeValues) {
    const values = new Map<string, Set<string>>();
    for (const { conditions } of atoms.values()) {
      for (const { driver } of conditions) {
        if (driver.kind !== 'setAttribute') continue;
        const name = driver.name.toLowerCase();
        values.set(name, (values.get(name) ?? new Set()).add(driver.value));
      }
    }
    attributeValues = values;
  }
  return attributeValues.get(attribute.toLowerCase());
}
