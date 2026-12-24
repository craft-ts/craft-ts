import type { Plugin } from 'vite';
import { compileTags, type TagReport } from './compile-tags.ts';

export interface CraftCompilerOptions {
  /** Decisions taken in every inspected module, refused tags included. */
  onReport?: (filename: string, tags: readonly TagReport[]) => void;
}

/** Opt in by adding this plugin. Serve, tests, dependencies and SSR stay untouched. */
export function craftCompiler(options: CraftCompilerOptions = {}): Plugin {
  return {
    name: 'craft-optional-compiler',
    enforce: 'pre',
    apply: (config, { command }) => command === 'build' && !config.build?.ssr,
    transform(source, id, transformOptions) {
      if (
        transformOptions?.ssr ||
        this?.environment?.config.consumer === 'server' ||
        id.includes('node_modules') ||
        id.includes('?') ||
        !/\.[cm]?ts$/.test(id) ||
        !source.includes('@craft-ts/component')
      )
        return null;
      const result = compileTags(source, id);
      if (result.reports.length) options.onReport?.(id, result.reports);
      return result.changed ? { code: result.code, map: result.map } : null;
    },
  };
}
