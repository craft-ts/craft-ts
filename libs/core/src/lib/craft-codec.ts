/**
 * A synchronous bidirectional conversion between a transport representation
 * and the value used by the application.
 *
 * The core only knows this small contract. Integrations for validation
 * libraries live in separate packages.
 */
export interface CraftCodec<Encoded, Decoded> {
  decode(input: Encoded): Decoded;
  encode(value: Decoded): Encoded;
}

/**
 * What a successful HTTP response carries besides its body: the decoder reads
 * headers (`Link`, `ETag`, `X-Total-Count`…) here and turns them into business
 * values.
 */
export type CraftHttpDecodeContext = {
  /** Untrusted data: any header may be absent or malformed. */
  readonly headers: Headers;
  readonly status: number;
};

/** A runtime decoder used for successful HTTP response bodies. */
export interface CraftDecoder<Decoded> {
  decode(
    input: unknown,
    context: CraftHttpDecodeContext,
  ): Decoded | Promise<Decoded>;
}
