/**
 * Every code the Craft injector can put on an error it throws. The list is the
 * source of truth and the type: a code outside it does not compile. The
 * reference page (`guide/diagnostics/dependency-injection.md`) and the
 * `craft-ts di-diagnostics` command are both verified against it.
 *
 * This is the dependency-injection catalogue only. It does not cover the other
 * `CRAFT_*` codes (deployment, security, server functions, transfer, …).
 */
export const CRAFT_DI_DIAGNOSTIC_CODES = [
  'CRAFT_DI_MISSING_PROVIDER',
  'CRAFT_DI_CIRCULAR_DEPENDENCY',
  'CRAFT_DI_NO_INJECTION_CONTEXT',
  'CRAFT_DI_PARENT_INJECTOR_DESTROYED',
] as const;

export type CraftDiDiagnosticCode = (typeof CRAFT_DI_DIAGNOSTIC_CODES)[number];

export type CraftDiDiagnosticDescription = Readonly<{
  code: CraftDiDiagnosticCode;
  title: string;
  cause: string;
  fix: string;
  example: string;
}>;

/**
 * Documentation of every dependency-injection code. The reference page and
 * this table are verified against each other, so a new code cannot ship
 * undocumented.
 */
export const CRAFT_DI_DIAGNOSTICS: Readonly<
  Record<CraftDiDiagnosticCode, CraftDiDiagnosticDescription>
> = Object.freeze({
  CRAFT_DI_MISSING_PROVIDER: {
    code: 'CRAFT_DI_MISSING_PROVIDER',
    title: 'A dependency has no provider',
    cause:
      'A token was requested from an injector that has no matching provider in its ancestry.',
    fix: 'Register a provider for the token at the application, route or service scope that owns the consumer. Use an optional lookup only when absence is expected.',
    example: 'createCraftInjector([{ token, useValue: value }])',
  },
  CRAFT_DI_CIRCULAR_DEPENDENCY: {
    code: 'CRAFT_DI_CIRCULAR_DEPENDENCY',
    title: 'A provider depends on itself',
    cause:
      'A provider factory requested its own token while it was resolving, directly or through another factory.',
    fix: 'Read `error.dependencyPath` to find the loop, then move the shared state into a separate provider that neither consumer depends on.',
    example: '[{ token: sharedToken, useValue: sharedState }]',
  },
  CRAFT_DI_NO_INJECTION_CONTEXT: {
    code: 'CRAFT_DI_NO_INJECTION_CONTEXT',
    title: 'The current injector was requested outside an injection context',
    cause:
      '`getCurrentCraftInjector()` ran, or `craftUse(...)` reached a global service, while no injector was active: there was no application to answer from.',
    fix: 'Run the synchronous call inside the owning injector, with `injector.run()` or `runInCraftContext(injector, ...)`. For a service, prefer resolving it once with `yield*` in the owning generator.',
    example: 'injector.run(() => getCurrentCraftInjector())',
  },
  CRAFT_DI_PARENT_INJECTOR_DESTROYED: {
    code: 'CRAFT_DI_PARENT_INJECTOR_DESTROYED',
    title: 'A child injector was requested from a destroyed parent',
    cause:
      'A child scope was created after its parent injector had been destroyed.',
    fix: 'Cancel late callbacks on cleanup, and create children only while their parent is alive.',
    example: 'if (!parent.destroyed) parent.createChild([]);',
  },
});
