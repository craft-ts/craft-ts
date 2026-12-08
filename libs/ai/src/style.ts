/**
 * `@craft-ts/ai/style` — the style tokens the AI overlay exposes to an
 * application's sheets.
 *
 * A `*.style.ts` may import style vocabulary and nothing else (the build
 * plugin evaluates it in Node), so it cannot import `@craft-ts/ai` itself.
 */
export { craftAiLauncherPosition } from './lib/ai-overlay.style';
