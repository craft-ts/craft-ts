/** Stable, actionable Craft diagnostics. Kept in a separate module so runtime consumers pay no bundle cost unless imported. */
export type CraftDiagnostic = Readonly<{
  code: string;
  title: string;
  cause: string;
  solution: string;
  example: string;
}>;

export const CRAFT_DIAGNOSTICS = [
  {
    code: 'CRAFT-DI-001',
    title: 'Craft dependency has no provider',
    cause:
      'A Craft token was requested from an injector that has no matching provider in its ancestry.',
    solution:
      'Register a provider for the token at the application, route, or service scope that owns the consumer. Use optional injection only when absence is expected.',
    example: 'createCraftInjector([{ token, useValue: value }])',
  },
  {
    code: 'CRAFT-DI-002',
    title: 'Circular provider dependency',
    cause: 'A provider requested itself directly or through another factory.',
    solution:
      'Inspect error.dependencyPath and move shared state into a separate provider that does not depend on either consumer.',
    example: '[{ token: sharedToken, useValue: sharedState }]',
  },
  {
    code: 'CRAFT-DI-003',
    title: 'Missing injection context',
    cause: 'The current injector was requested outside an active context.',
    solution: 'Run the synchronous lookup inside the owning injector context.',
    example: 'injector.run(() => getCurrentCraftInjector())',
  },
  {
    code: 'CRAFT-DI-004',
    title: 'Destroyed parent injector',
    cause:
      'A new child scope was requested after its parent had been destroyed.',
    solution:
      'Cancel late callbacks on cleanup and create children only while their parent is alive.',
    example: 'if (!parent.destroyed) parent.createChild([]);',
  },
] as const satisfies readonly CraftDiagnostic[];

export function getCraftDiagnostic(code: string): CraftDiagnostic | undefined {
  return CRAFT_DIAGNOSTICS.find((diagnostic) => diagnostic.code === code);
}
