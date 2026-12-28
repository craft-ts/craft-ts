import type { DependencyGraph } from './dependency-graph.js';

/**
 * A `.tsrx` the graph could not read is missing with everything it declares: a
 * graph or a check built without it would pass for a complete one.
 */
export function assertReadableTsrx(graph: DependencyGraph): void {
  const unreadable = (graph.diagnostics ?? []).filter(
    ({ code, message, proof }) =>
      code === 'unreadable-source' &&
      (proof?.filePath.endsWith('.tsrx') || /\.tsrx\b/.test(message)),
  );
  if (unreadable.length === 0) return;
  throw new Error(
    [
      'Some .tsrx sources cannot be read:',
      ...unreadable.map(({ message, proof }) =>
        proof
          ? `  ${proof.filePath}${proof.line === undefined ? '' : `:${proof.line}`} — ${message}`
          : `  ${message}`,
      ),
      "Pass --runExternalCode, which runs the content mappers of the tsconfig (code of the project), with a `contentMappers` entry for '.tsrx' in that tsconfig.",
    ].join('\n'),
  );
}
