// `@tsrx/core` publie son JavaScript à la place de ses types : on ne déclare que
// ce qui est appelé, et l'arbre rendu est vérifié à la lecture (`ast.ts`).
declare module '@tsrx/core' {
  export function parseModule(source: string, filename: string): unknown;
}
