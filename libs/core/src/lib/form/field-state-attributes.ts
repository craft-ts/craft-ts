/**
 * The state attributes a bound control shares between its template and its
 * field. The template's last value is remembered here: while the field imposes
 * its own, a template write waits, and it comes back when the field lets go.
 * Read from the element, it could not be told apart from the field's, on a
 * hydrated page in particular.
 */
import type { CraftDomAdapter } from '../host/craft-dom';

export type FieldStateAttribute =
  | 'disabled'
  | 'aria-disabled'
  | 'readonly'
  | 'required'
  | 'pattern'
  | 'min'
  | 'max'
  | 'minlength'
  | 'maxlength';

const NAMES: ReadonlySet<string> = new Set<FieldStateAttribute>([
  'disabled',
  'aria-disabled',
  'readonly',
  'required',
  'pattern',
  'min',
  'max',
  'minlength',
  'maxlength',
]);

interface Slot {
  template?: unknown;
  held?: boolean;
}

const slots = new WeakMap<object, Map<string, Slot>>();

function slotOf(element: object, name: string): Slot {
  let byName = slots.get(element);
  if (!byName) slots.set(element, (byName = new Map()));
  let slot = byName.get(name);
  if (!slot) byName.set(name, (slot = {}));
  return slot;
}

/**
 * @internal
 * Records what the template writes. True when the field holds the attribute, so
 * the renderer must leave the element alone.
 */
export function ɵkeepTemplateFieldState(
  element: object,
  name: string,
  value: unknown,
): boolean {
  if (!NAMES.has(name)) return false;
  const slot = slotOf(element, name);
  slot.template = value;
  return slot.held === true;
}

/** The DOM property behind the boolean ones; the others are attributes only. */
const PROPERTIES: Partial<Record<FieldStateAttribute, string>> = {
  disabled: 'disabled',
  readonly: 'readOnly',
  required: 'required',
};

function write(
  renderer: CraftDomAdapter,
  element: Element,
  name: FieldStateAttribute,
  value: unknown,
): void {
  const absent = value === undefined || value === null || value === false;
  const property = PROPERTIES[name];
  if (property) renderer.setProperty(element, property, !absent);
  else if (absent) renderer.removeAttribute(element, name);
  else {
    renderer.setAttribute(element, name, value === true ? '' : String(value));
  }
}

/** The field imposes `value` on the attribute. */
export function imposeFieldState(
  renderer: CraftDomAdapter,
  element: Element,
  name: FieldStateAttribute,
  value: string | true,
): void {
  slotOf(element, name).held = true;
  write(renderer, element, name, value);
}

/**
 * The field has nothing to say about the attribute: the template's value is
 * put back. `initial` also cleans up what a server render wrote for the field.
 */
export function releaseFieldState(
  renderer: CraftDomAdapter,
  element: Element,
  name: FieldStateAttribute,
  initial = false,
): void {
  const slot = slotOf(element, name);
  if (!slot.held && !initial) return;
  slot.held = false;
  write(renderer, element, name, slot.template);
}
