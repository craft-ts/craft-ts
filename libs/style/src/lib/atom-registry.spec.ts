import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// oxlint-disable-next-line @nx/enforce-module-boundaries -- The graph check reads the shared import-graph walker from workspace tooling.
import {
  modulesOfEntry,
  packagesOfEntry,
} from '../../../../tools/entry-imports.mjs';
import { asyncSlot } from './async-slot.ts';
import { interaction } from './axes/index.ts';
import {
  asyncSlotPlacementsOfAtoms,
  selfStateClassesOfAtoms,
  ɵasyncSlotPlacementOfClass,
  ɵcraftStyleClassesForSelfState,
} from './atom-registry.ts';
import { display } from './props/index.ts';
import {
  craftStyles,
  registeredAtoms,
  resetStyleRegistry,
  when,
} from './styles.ts';

/** Stand-ins for what the build plugin will write in the two tables. */
const tables = vi.hoisted(() => ({
  slots: [] as [string, 'over' | 'replace'][],
  states: {
    hover: [] as string[],
    focus: [] as string[],
    active: [] as string[],
  },
}));

vi.mock('./prebuilt-async-slots.ts', () => ({
  prebuiltAsyncSlots: tables.slots,
}));
vi.mock('./prebuilt-self-states.ts', () => ({
  prebuiltSelfStates: tables.states,
}));

beforeEach(() => {
  tables.slots.length = 0;
  Object.values(tables.states).forEach((names) => (names.length = 0));
  resetStyleRegistry();
});

const STATES = ['hover', 'focus', 'active'] as const;

const sheet = () =>
  craftStyles('card', {
    over: [asyncSlot.overlay],
    stack: [asyncSlot.stack],
    hover: [when(interaction.hover, [display.block])],
    focus: [when(interaction.focus, [display.flex])],
    active: [when(interaction.active, [display.grid])],
  });

/** The atom of a slot class that decides its placement. */
const atomNamed = (classes: string, property: string): string => {
  const names = classes.split(' ');
  const atom = registeredAtoms().find(
    (rule) => names.includes(rule.className) && rule.property === property,
  );
  if (!atom) throw new Error(`no '${property}' atom in '${classes}'`);
  return atom.className;
};

describe('asyncSlot placements', () => {
  it('reads the table alone', () => {
    tables.slots.push(['built-over', 'over'], ['built-stack', 'replace']);
    expect(ɵasyncSlotPlacementOfClass('built-over')).toBe('over');
    expect(ɵasyncSlotPlacementOfClass('built-stack')).toBe('replace');
    expect(ɵasyncSlotPlacementOfClass('unknown constructor')).toBeUndefined();
  });

  it('reads the registry alone', () => {
    const card = sheet();
    expect(ɵasyncSlotPlacementOfClass(card.over)).toBe('over');
    expect(ɵasyncSlotPlacementOfClass(card.stack)).toBe('replace');
    expect(ɵasyncSlotPlacementOfClass(card.hover)).toBeUndefined();
  });

  it('reads both at once', () => {
    tables.slots.push(['built-over', 'over']);
    const card = sheet();
    expect(ɵasyncSlotPlacementOfClass('built-over')).toBe('over');
    expect(ɵasyncSlotPlacementOfClass(card.stack)).toBe('replace');
    expect(ɵasyncSlotPlacementOfClass(`${card.stack} built-over`)).toBe('over');
  });

  it("lets 'over' from the table win over 'replace' from the registry", () => {
    const card = sheet();
    const atom = atomNamed(card.stack, '--craft-slot-display');
    tables.slots.push([atom, 'over']);
    expect(ɵasyncSlotPlacementOfClass(atom)).toBe('over');
  });

  it("lets 'over' from the registry win over 'replace' from the table", () => {
    const card = sheet();
    const atom = atomNamed(card.over, '--craft-slot-position');
    tables.slots.push([atom, 'replace'], ['built-stack', 'replace']);
    expect(ɵasyncSlotPlacementOfClass(atom)).toBe('over');
    expect(ɵasyncSlotPlacementOfClass(`built-stack ${card.over}`)).toBe('over');
  });

  it('derives with one rule what the reader answers', () => {
    const card = sheet();
    const placements = asyncSlotPlacementsOfAtoms(registeredAtoms());
    expect(placements.size).toBeGreaterThan(0);
    for (const [name, placement] of placements) {
      expect(ɵasyncSlotPlacementOfClass(name)).toBe(placement);
    }
    expect(placements.get(atomNamed(card.over, '--craft-slot-position'))).toBe(
      'over',
    );
  });

  it('sees a sheet registered after a first read', () => {
    craftStyles('first', { root: [display.block] });
    expect(ɵasyncSlotPlacementOfClass('none')).toBeUndefined();
    const late = craftStyles('late', { root: [asyncSlot.overlay] });
    expect(ɵasyncSlotPlacementOfClass(late.root)).toBe('over');
  });

  it('forgets its cache on a reset followed by as many atoms', () => {
    const before = craftStyles('a', { root: [asyncSlot.stack] });
    const size = registeredAtoms().length;
    expect(ɵasyncSlotPlacementOfClass(before.root)).toBe('replace');
    resetStyleRegistry();
    const after = craftStyles('b', { root: [asyncSlot.overlay] });
    expect(registeredAtoms()).toHaveLength(size);
    expect(ɵasyncSlotPlacementOfClass(after.root)).toBe('over');
  });

  it('keeps the table through a reset', () => {
    tables.slots.push(['built-over', 'over']);
    resetStyleRegistry();
    expect(ɵasyncSlotPlacementOfClass('built-over')).toBe('over');
  });
});

describe.each(STATES)('classes of the %s state', (state) => {
  it('reads the table alone', () => {
    tables.states[state].push('built');
    expect([...ɵcraftStyleClassesForSelfState(state)]).toEqual(['built']);
  });

  it('reads the registry alone', () => {
    const card = sheet();
    expect([...ɵcraftStyleClassesForSelfState(state)]).toEqual([card[state]]);
    expect(selfStateClassesOfAtoms(registeredAtoms(), state)).toEqual(
      new Set([card[state]]),
    );
  });

  it('reads both at once', () => {
    tables.states[state].push('built');
    const card = sheet();
    expect(ɵcraftStyleClassesForSelfState(state)).toEqual(
      new Set(['built', card[state]]),
    );
  });

  it('follows additions and resets', () => {
    expect(ɵcraftStyleClassesForSelfState(state).size).toBe(0);
    const card = sheet();
    expect(ɵcraftStyleClassesForSelfState(state)).toEqual(
      new Set([card[state]]),
    );
    resetStyleRegistry();
    expect(ɵcraftStyleClassesForSelfState(state).size).toBe(0);
  });
});

describe('what the small modules load', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const graphOf = (entry: string) =>
    [...modulesOfEntry(join(here, entry))]
      .map((file) => relative(here, file))
      .sort();

  it('atom-registry.ts loads its tables and nothing else', () => {
    expect(graphOf('atom-registry.ts')).toEqual([
      'atom-registry.ts',
      'prebuilt-async-slots.ts',
      'prebuilt-self-states.ts',
    ]);
    expect([...packagesOfEntry(join(here, 'atom-registry.ts'))]).toEqual([]);
  });

  it('assign.ts loads nothing else', () => {
    expect(graphOf('assign.ts')).toEqual(['assign.ts']);
    expect([...packagesOfEntry(join(here, 'assign.ts'))]).toEqual([]);
  });
});
