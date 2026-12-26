/**
 * `@craft-ts/style` — the whole style vocabulary.
 *
 * Tokens, kinds, typed custom properties, the generated property table, axes,
 * sheets and context obligations. The core carries two opaque channels for it
 * and interprets neither; every piece of CSS meaning lives here.
 *
 * The build-time emitter is a separate entry point (`@craft-ts/style/vite`) so
 * that importing the vocabulary never drags Node APIs into the browser bundle.
 */
export * from './lib/tokens/index.ts';
export * from './lib/kinds.ts';
export * from './lib/css-vars.ts';
export * from './lib/props/index.ts';
export * from './lib/axes/index.ts';
export * from './lib/obligations.ts';
export * from './lib/async-slot.ts';
export * from './lib/styles.ts';
export * from './lib/pseudo.ts';
export * from './lib/animation.ts';
export * from './lib/font.ts';
export * from './lib/global/index.ts';
export * from './lib/values.ts';
export { ɵbeginStyleModule, ɵendStyleModule } from './lib/dev-modules.ts';
