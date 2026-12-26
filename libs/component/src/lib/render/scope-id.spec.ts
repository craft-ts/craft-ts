// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { scopeIdFor } from './scope-id';

describe('Craft scopes', () => {
  it('returns the same id for a definition and rejects duplicate names', () => {
    const definition = {};
    expect(scopeIdFor(definition, 'Card')).toBe('Card');
    expect(scopeIdFor(definition, 'Card')).toBe('Card');
    expect(() => scopeIdFor({}, 'Card')).toThrow(/already used/);
  });

  it('accepts on a later request the component of a module evaluated again', () => {
    const before = {};
    const edited = {};
    const firstRequest = new Map<string, object>();
    expect(scopeIdFor(before, 'Panel', firstRequest)).toBe('Panel');
    expect(scopeIdFor(edited, 'Panel', new Map())).toBe('Panel');
    expect(() => scopeIdFor(edited, 'Panel', firstRequest)).toThrow(
      /already used/,
    );
  });

  it('still refuses two components of one name on a later request', () => {
    const [one, other] = [{}, {}];
    scopeIdFor(one, 'Row', new Map());
    scopeIdFor(other, 'Row', new Map());
    const request = new Map<string, object>();
    scopeIdFor(one, 'Row', request);
    expect(() => scopeIdFor(other, 'Row', request)).toThrow(/already used/);
  });
});
