/**
 * A file received by a server function. Internal until a function can declare
 * one.
 *
 * `declaredName` and `declaredType` are what the sender claims. Craft never
 * builds a path or a header from them, and never takes a security decision on
 * them.
 */
export type ɵServerFunctionFile = Readonly<{
  declaredName: string;
  declaredType: string;
  size: number;
  stream: () => ReadableStream<Uint8Array>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}>;

export function ɵserverFunctionFile(file: File): ɵServerFunctionFile {
  return Object.freeze({
    declaredName: file.name,
    declaredType: file.type,
    size: file.size,
    stream: () => file.stream(),
    arrayBuffer: () => file.arrayBuffer(),
  });
}
