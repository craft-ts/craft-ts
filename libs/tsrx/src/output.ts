import { encode, type SourceMapSegment } from '@jridgewell/sourcemap-codec';

/**
 * Un morceau du code produit. `from`/`to` désignent le texte `.tsrx` dont il
 * vient ; `verbatim` quand les deux textes sont identiques.
 */
export interface Part {
  readonly text: string;
  readonly from?: number;
  readonly to?: number;
  readonly verbatim?: boolean;
}

export interface Position {
  readonly sourceStart: number;
  readonly sourceLength: number;
  readonly generatedStart: number;
  readonly generatedLength: number;
}

export function print(parts: readonly Part[]): {
  code: string;
  positions: Position[];
} {
  let code = '';
  const positions: Position[] = [];
  for (const part of parts) {
    if (part.from !== undefined && part.to !== undefined && part.text) {
      positions.push({
        sourceStart: part.from,
        sourceLength: part.to - part.from,
        generatedStart: code.length,
        generatedLength: part.text.length,
      });
    }
    code += part.text;
  }
  return { code, positions };
}

export interface SourceMap {
  readonly version: 3;
  readonly sources: string[];
  readonly sourcesContent: string[];
  readonly names: string[];
  readonly mappings: string;
}

/** Carte de source v3 : un segment par début de mot ou de signe. */
export function sourceMap(
  parts: readonly Part[],
  source: string,
  filename: string,
): SourceMap {
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++)
    if (source[i] === '\n') lineStarts.push(i + 1);
  const original = (offset: number): [number, number] => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (lineStarts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return [low, offset - lineStarts[low]];
  };

  const lines: SourceMapSegment[][] = [[]];
  let column = 0;
  for (const part of parts) {
    const { text, from } = part;
    for (let i = 0; i < text.length; i++) {
      const boundary =
        i === 0 ||
        text[i - 1] === '\n' ||
        (part.verbatim === true &&
          !(/\w/.test(text[i]) && /\w/.test(text[i - 1])));
      if (boundary && text[i] !== '\n') {
        if (from === undefined) lines[lines.length - 1].push([column]);
        else {
          const [line, sourceColumn] = original(
            part.verbatim ? from + i : from,
          );
          lines[lines.length - 1].push([column, 0, line, sourceColumn]);
        }
      }
      if (text[i] === '\n') {
        lines.push([]);
        column = 0;
      } else column++;
    }
  }

  return {
    version: 3,
    sources: [filename],
    sourcesContent: [source],
    names: [],
    mappings: encode(lines),
  };
}
