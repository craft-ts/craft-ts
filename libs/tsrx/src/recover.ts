// La frappe en cours : `objet.` sans nom rend le fichier illisible pour
// `@tsrx/core`, même en mode `loose`, et le serveur de langage n'a alors plus
// rien à compléter. Pour lui seul, un nom est posé après le point ; l'erreur
// reste signalée. La compilation de production, elle, continue de refuser.
import { compile, type CompileResult } from './compile.ts';
import { TsrxCompileError } from './error.ts';
import type { Position } from './output.ts';

const MISSING = '__craftMissingName';

export interface Recovery {
  readonly result: CompileResult;
  /** Le point resté sans nom, dans le `.tsrx`. */
  readonly dot: number;
}

export function recoverTrailingDot(
  source: string,
  filename: string,
  error: unknown,
): Recovery | undefined {
  if (!(error instanceof TsrxCompileError)) return undefined;
  const before = source.slice(0, error.pos).trimEnd();
  if (!before.endsWith('.') || before.endsWith('..')) return undefined;
  const at = before.length;
  let result: CompileResult;
  try {
    result = compile(
      source.slice(0, at) + MISSING + source.slice(at),
      filename,
    );
  } catch {
    // Une autre faute subsiste : c'est la première qui est rapportée.
    return undefined;
  }
  return {
    result: {
      ...result,
      positions: result.positions.flatMap((position) =>
        withoutMissing(position, at),
      ),
    },
    dot: at - 1,
  };
}

/** Une plage du texte complété, ramenée au texte écrit. */
function withoutMissing(position: Position, at: number): Position[] {
  const { sourceStart, sourceLength, generatedStart, generatedLength } =
    position;
  const sourceEnd = sourceStart + sourceLength;
  const end = at + MISSING.length;
  if (sourceEnd <= at) return [position];
  if (sourceStart >= end)
    return [{ ...position, sourceStart: sourceStart - MISSING.length }];
  // La plage couvre le nom ajouté : ce qui le précède, puis ce qui le suit.
  const head = Math.max(at - sourceStart, 0);
  const tail = Math.max(sourceEnd - end, 0);
  return [
    ...(head
      ? [
          {
            sourceStart,
            sourceLength: head,
            generatedStart,
            generatedLength: head,
          },
        ]
      : []),
    ...(tail
      ? [
          {
            sourceStart: at,
            sourceLength: tail,
            generatedStart: generatedStart + generatedLength - tail,
            generatedLength: tail,
          },
        ]
      : []),
  ];
}
