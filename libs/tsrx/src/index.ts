import { compile } from './compile.ts';
import { TsrxCompileError } from './error.ts';
import { recoverTrailingDot } from './recover.ts';

export { compile, type CompileResult } from './compile.ts';
export { TsrxCompileError } from './error.ts';
export type { Position, SourceMap } from './output.ts';

/** Ce que `@tsrx/content-mapper` (tsrs) et `tsrx-tsc` attendent d'un compilateur. */
export function compile_to_volar_mappings(source: string, filename: string) {
  let result;
  const errors: { message: string; pos: number; end: number }[] = [];
  try {
    result = compile(source, filename);
  } catch (error) {
    const recovery = recoverTrailingDot(source, filename, error);
    if (recovery) {
      result = recovery.result;
      errors.push({
        message: 'Un nom est attendu après `.`',
        pos: recovery.dot,
        end: recovery.dot + 1,
      });
    } else {
      // Le mappeur affiche `message` à la position `pos` : sans le chemin répété.
      if (error instanceof TsrxCompileError)
        error.message = error.message.replace(/ \([^()]*:\d+:\d+\)$/, '');
      throw error;
    }
  }
  return {
    code: result.code,
    mappings: result.positions.map((position) => ({
      sourceOffsets: [position.sourceStart],
      generatedOffsets: [position.generatedStart],
      lengths: [position.sourceLength],
      generatedLengths: [position.generatedLength],
      data: {
        verification: true,
        completion: true,
        semantic: true,
        navigation: true,
        structure: true,
        format: false,
      },
    })),
    cssMappings: [],
    scriptMappings: [],
    errors,
  };
}
