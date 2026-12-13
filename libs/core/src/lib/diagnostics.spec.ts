import { describe, expect, it } from 'vitest';
import { CRAFT_DIAGNOSTICS, getCraftDiagnostic } from './diagnostics';

describe('Craft diagnostics catalogue', () => {
  it('has unique stable codes and complete actionable guidance', () => {
    const codes = CRAFT_DIAGNOSTICS.map(({ code }) => code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const diagnostic of CRAFT_DIAGNOSTICS) {
      expect(diagnostic.cause.length).toBeGreaterThan(10);
      expect(diagnostic.solution.length).toBeGreaterThan(10);
      expect(diagnostic.example.length).toBeGreaterThan(3);
    }
  });
  it('looks up a diagnostic by code', () => {
    expect(getCraftDiagnostic('CRAFT-DI-001')?.title).toBe(
      'Craft dependency has no provider',
    );
    expect(getCraftDiagnostic('CRAFT-NOPE')).toBeUndefined();
  });
});
