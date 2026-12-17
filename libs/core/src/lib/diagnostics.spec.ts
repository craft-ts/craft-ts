import { describe, expect, it } from 'vitest';
import { CRAFT_DI_DIAGNOSTIC_CODES, CRAFT_DI_DIAGNOSTICS } from './diagnostics';
import {
  createCraftInjector,
  getCurrentCraftInjector,
} from './host/craft-injector';

describe('dependency-injection diagnostics', () => {
  it('describes every code once, with a cause, a fix and an example', () => {
    expect(new Set(CRAFT_DI_DIAGNOSTIC_CODES).size).toBe(
      CRAFT_DI_DIAGNOSTIC_CODES.length,
    );
    expect(Object.keys(CRAFT_DI_DIAGNOSTICS).sort()).toEqual(
      [...CRAFT_DI_DIAGNOSTIC_CODES].sort(),
    );
    for (const code of CRAFT_DI_DIAGNOSTIC_CODES) {
      const description = CRAFT_DI_DIAGNOSTICS[code];
      expect(description.code).toBe(code);
      expect(code).toMatch(/^CRAFT_DI_[A-Z_]+$/);
      expect(description.cause.length).toBeGreaterThan(10);
      expect(description.fix.length).toBeGreaterThan(10);
      expect(description.example.length).toBeGreaterThan(3);
    }
  });

  it('puts each code on the error the injector actually throws', () => {
    const token = {};
    const root = createCraftInjector([
      { token, useFactory: (injector) => injector.get(token) },
    ]);
    const thrown: unknown[] = [];
    try {
      for (const attempt of [
        () => root.get({}),
        () => root.get(token),
        () => getCurrentCraftInjector(),
      ]) {
        try {
          attempt();
        } catch (error) {
          thrown.push(error);
        }
      }
    } finally {
      root.destroy();
    }
    try {
      root.createChild([]);
    } catch (error) {
      thrown.push(error);
    }

    expect(thrown.map((error) => (error as { code?: string }).code)).toEqual([
      'CRAFT_DI_MISSING_PROVIDER',
      'CRAFT_DI_CIRCULAR_DEPENDENCY',
      'CRAFT_DI_NO_INJECTION_CONTEXT',
      'CRAFT_DI_PARENT_INJECTOR_DESTROYED',
    ]);
    // The four conditions cover the whole catalogue, so a new code needs a case here.
    expect(
      new Set(thrown.map((error) => (error as { code: string }).code)),
    ).toEqual(new Set(CRAFT_DI_DIAGNOSTIC_CODES));
  });
});
