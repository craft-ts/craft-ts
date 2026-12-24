import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { expect, it } from 'vitest';

it.skipIf(process.platform === 'win32')(
  'runs craft through a node_modules/.bin symlink',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'craft-bin-'));
    try {
      await build({
        configFile: false,
        logLevel: 'silent',
        // The bundled .cjs rules ship as separate CommonJS files once published.
        define: { __filename: JSON.stringify('craft-rules.cjs') },
        build: {
          ssr: resolve(import.meta.dirname, 'craft.ts'),
          // Same depth as in the package: the bundle reads ../../../package.json.
          outDir: join(root, 'package', 'src', 'bin'),
          rollupOptions: { output: { entryFileNames: 'craft.mjs' } },
        },
      });
      writeFileSync(join(root, 'package.json'), '{"version":"0.0.0"}');
      const modules = join(root, 'node_modules');
      mkdirSync(join(modules, '.bin'), { recursive: true });
      const installed = resolve(
        import.meta.dirname,
        '../../../../node_modules',
      );
      for (const name of readdirSync(installed)) {
        if (name.startsWith('.')) continue;
        symlinkSync(join(installed, name), join(modules, name), 'dir');
      }
      const binary = join(modules, '.bin', 'craft');
      symlinkSync(join(root, 'package', 'src', 'bin', 'craft.mjs'), binary);
      const result = spawnSync(process.execPath, [binary, '--help'], {
        encoding: 'utf8',
      });
      expect(result.stderr).toBe('');
      expect(result.stdout).toContain('--workspace <standalone|nx>');
      expect(result.status).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  120_000,
);
