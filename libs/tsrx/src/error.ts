/** Refus de compilation, placé dans la source `.tsrx`. */
export class TsrxCompileError extends Error {
  readonly pos: number;
  readonly end: number;
  readonly filename: string;
  /** Ligne et colonne, à partir de 1. */
  readonly loc: { readonly line: number; readonly column: number };

  constructor(
    reason: string,
    source: string,
    filename: string,
    start: number,
    end: number,
  ) {
    const before = source.slice(0, start).split('\n');
    const line = before.length;
    const column = before[before.length - 1].length + 1;
    super(`${reason} (${filename}:${line}:${column})`);
    this.name = 'TsrxCompileError';
    this.filename = filename;
    this.pos = start;
    this.end = end;
    this.loc = { line, column };
  }
}
