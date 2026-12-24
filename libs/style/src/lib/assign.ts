/**
 * `assign` in a file of its own: a component that writes a variable at run time
 * must not load the variable registry with it.
 */
import type { CssVarDeclaration } from './css-vars.ts';

/** Inference site carried by a variable token; declared for types only. */
export declare const VAR_VALUE: unique symbol;

/**
 * The single gateway to the dynamic side. Returns an inline style object, to be
 * bound to `style:` — readable by the existing renderer with no change, and
 * invisible to the visual matrix, because a variable is not an axis.
 */
export function assign<Value>(
  token: {
    readonly [VAR_VALUE]?: Value;
    readonly declaration: CssVarDeclaration;
  },
  value: Value & { readonly css: string },
): Readonly<Record<`--${string}`, string>> {
  // The key type is narrow on purpose: the renderer's `style:` binding accepts
  // a record of custom properties, and a plain `Record<string, string>` would
  // widen into "any CSS property", which is not what this returns.
  return { [token.declaration.name]: value.css };
}
