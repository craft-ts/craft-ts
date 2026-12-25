// Vite follows NODE_ENV: with `development` in the terminal, a build takes the
// development version of the frameworks (`solid-js/dist/dev.js`) and keeps the
// tools behind `import.meta.env.DEV`. Every measure of that build is wrong.
export function requireProduction() {
  if (process.env.NODE_ENV === 'production') return;
  throw new Error(
    `Measures need a production build: run with NODE_ENV=production (found ${process.env.NODE_ENV ?? 'nothing'}).`,
  );
}

/** Reads the build itself: the resolved mode, then the modules it kept. */
export function productionOnly() {
  return {
    name: 'production-only',
    configResolved(config) {
      if (!config.isProduction || config.env.DEV)
        throw new Error('This build is not a production build.');
    },
    generateBundle(_options, bundle) {
      const development = Object.values(bundle)
        .flatMap((file) => (file.type === 'chunk' ? file.moduleIds : []))
        .filter((id) =>
          /node_modules\/.*(\/dist\/dev\.js|[./]development\.m?js)$/.test(
            id.split('?')[0],
          ),
        );
      if (development.length)
        throw new Error(
          `Development modules in the build:\n${development.join('\n')}`,
        );
    },
  };
}
