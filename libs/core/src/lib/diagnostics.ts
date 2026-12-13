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
    example:
      "const { Worker } = craftService({ name: 'Worker' }, function* () { yield* dependency(); });",
  },
  {
    code: 'CRAFT-DI-002',
    title: 'Route dependency is not provided',
    cause:
      'A route declares a service dependency that is not available from its route or parent providers.',
    solution:
      'Add the service to the route providers or to an ancestor route provider list.',
    example:
      "craftRoute('users', { loadComponent }).withProviders(() => [provideUsers()])",
  },
  {
    code: 'CRAFT-IN-001',
    title: 'Required service input is missing',
    cause: 'A required input was read before its owner supplied a value.',
    solution:
      'Bind the input at the component boundary or declare it optional only if the service can operate without it.',
    example: 'const userId = craftInput.required<string>();',
  },
  {
    code: 'CRAFT-GEN-001',
    title: 'Unsupported yield in Craft generator',
    cause:
      'The generator yielded a value that is not a supported Craft instruction.',
    solution:
      'Yield a Craft primitive/instruction, or move ordinary asynchronous work into a supported task primitive.',
    example:
      "const data = yield* query('users', { params: () => '1', loader: loadUsers });",
  },
] as const satisfies readonly CraftDiagnostic[];

export function getCraftDiagnostic(code: string): CraftDiagnostic | undefined {
  return CRAFT_DIAGNOSTICS.find((diagnostic) => diagnostic.code === code);
}
