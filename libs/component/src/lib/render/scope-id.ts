import { isCraftDevMode } from '@craft-ts/core';

const definitionsByScope = new WeakMap<object, string>();
const definitionsByName = new Map<string, object>();

/**
 * Returns the stable scope token associated with a Craft definition.
 *
 * The definition object is deliberately used as the identity instead of the
 * callable component. A piped component is a new callable that can still
 * share the original definition metadata.
 *
 * A name is unique within `names`: the whole page in a browser, one request on
 * a server. A development server outlives the modules it evaluates again, and
 * the component of an edited module is a new definition with the same name.
 */
export function scopeIdFor(
  definition: object,
  name: string,
  names: Map<string, object> = definitionsByName,
): string {
  const existing = definitionsByScope.get(definition);
  const scope = existing ?? name;
  const owner = names.get(scope);
  if (owner === definition) return scope;
  if (owner && isCraftDevMode()) {
    throw new Error(
      `Craft style scope name "${name}" is already used by "${definitionsByScope.get(owner) ?? name}". ` +
        'Component and directive names must be unique.',
    );
  }

  definitionsByScope.set(definition, scope);
  names.set(scope, definition);
  return scope;
}
