/**
 * The factories that declare a component. Every script that finds components
 * in source text asks here: a name missing from this list is a component the
 * graph and its checks do not see.
 */
export const COMPONENT_DECLARATION_FACTORIES: ReadonlySet<string> = new Set([
  'craftComponent',
  'craftGenericComponent',
]);

export const isComponentDeclarationCallee = (callee: string): boolean =>
  COMPONENT_DECLARATION_FACTORIES.has(callee);
