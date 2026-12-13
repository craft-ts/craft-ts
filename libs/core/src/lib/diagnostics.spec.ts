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
import {
  createCraftInjector,
  getCurrentCraftInjector,
} from './host/craft-injector';
it('exposes stable codes on actual injector failures', () => {
  const token = {};
  const root = createCraftInjector([
    { token, useFactory: (injector) => injector.get(token) },
  ]);
  try {
    expect(() => root.get({})).toThrow(
      expect.objectContaining({ code: 'CRAFT-DI-001' }),
    );
    expect(() => root.get(token)).toThrow(
      expect.objectContaining({ code: 'CRAFT-DI-002' }),
    );
    expect(getCurrentCraftInjector).toThrow(
      expect.objectContaining({ code: 'CRAFT-DI-003' }),
    );
  } finally {
    root.destroy();
  }
  expect(() => root.createChild([])).toThrow(
    expect.objectContaining({ code: 'CRAFT-DI-004' }),
  );
});
