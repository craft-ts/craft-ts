import { describe, expect, it } from 'vitest';
import { createSummary, parseCreateArgs } from './craft.ts';

describe('craft create', () => {
  it.each(['--template-obligations', '--no-template-obligations'])(
    'does not accept the retired option %s',
    (option) => {
      expect(() => parseCreateArgs([option])).toThrow(
        `Unknown option ${option}.`,
      );
    },
  );
});

describe('craft create summary', () => {
  const result = (kind: 'nx' | 'standalone', detected?: true) => ({
    directory: '/work/apps/my-app',
    backendRuntime: 'none' as const,
    agents: [],
    workspaceDetected: detected,
    config: {
      workspace: { kind, rootDir: '/work', projectName: 'my-app' },
    },
  });

  it('says when a parent nx.json made it choose Nx, and how to start there', () => {
    const summary = createSummary(result('nx', true)).join('\n');

    expect(summary).toContain(
      'Workspace: Nx, chosen because /work/nx.json exists. Pass --workspace=standalone for a standalone project.',
    );
    expect(summary).toContain(
      'Next: cd /work && npm install && npm run my-app:dev',
    );
  });

  it('starts a standalone app from its own folder', () => {
    const summary = createSummary(result('standalone')).join('\n');

    expect(summary).not.toContain('Workspace:');
    expect(summary).toContain(
      'Next: cd /work/apps/my-app && npm install && npm run dev',
    );
  });
});
