import { describe, expect, it } from 'vitest';
import { loadCraftMcpResources } from './resources.js';

describe('loadCraftMcpResources', () => {
  it('loads bundled docs, skills, and agent files from the package', () => {
    const resources = loadCraftMcpResources();
    expect(resources.pages.length).toBeGreaterThan(20);
    expect(resources.skills.map((skill) => skill.name)).toEqual([
      'craft-ts',
      'craft-ts-architecture-tests',
      'craft-ts-effect-v4',
      'craft-ts-i18n',
      'craft-ts-routes',
      'craft-ts-service-migration',
      'craft-ts-style',
      'migrate-to-craft-ts',
      'translate-spec-to-craft-ts',
    ]);
    expect(resources.bestPractices).toContain('yield*');
    expect(resources.agentsMd).toContain('@craft-ts/core');
  });

  it('ships one declarative review for new code and migrations', () => {
    const { bestPractices, skills } = loadCraftMcpResources();
    expect(bestPractices).toContain('including in a new project');
    const craft = skills.find((skill) => skill.name === 'craft-ts')?.markdown;
    const migration = skills.find(
      (skill) => skill.name === 'migrate-to-craft-ts',
    )?.markdown;
    expect(craft).toContain('## Declarative review');
    expect(craft).toContain('craftRules.configs.declarative');
    expect(craft).toContain("project's formatter");
    expect(migration).toContain(
      '**Declarative review** in the general `craft-ts`',
    );
    expect(migration).toContain('whole migrated scope');
    expect(migration).not.toContain('## Declarative review');
    expect(migration).not.toContain("craftExpose('set', set)");
  });

  it('ships the modeling and review reference linked from the CraftTS skill', () => {
    const { skills } = loadCraftMcpResources();
    const skill = skills.find(({ name }) => name === 'craft-ts');
    const reference = 'modeling-and-review.md';
    expect(skill?.markdown).toContain(`(references/${reference})`);
    expect(skill?.references[reference]).toContain(
      'Model exclusive phases as variants',
    );
    expect(skill?.references[reference]).toContain(
      'Tag failures by the recovery they require',
    );
    expect(skill?.references[reference]).toContain(
      'Comment the decision, not the statement',
    );
  });

  it('treats architecture tests as a baseline and anti-regression contract', () => {
    const resources = loadCraftMcpResources();
    const architecture = resources.skills.find(
      (skill) => skill.name === 'craft-ts-architecture-tests',
    );
    expect(architecture?.markdown).toContain('craft-migrate-architecture');
    expect(architecture?.markdown).toContain(
      'Do not add an architecture rule for the feature',
    );
    expect(resources.bestPractices).toContain('craft-ts-architecture-tests');
    expect(resources.bestPractices).toContain(
      'Do not add an architecture rule for the feature',
    );
    expect(resources.agentsMd).toContain('without an Angular dependency');
    expect(resources.agentsMd).toContain('architecture/');
    expect(
      resources.skills.find(
        (skill) => skill.name === 'translate-spec-to-craft-ts',
      )?.markdown,
    ).toContain('Baseline helper already covering this');
  });
});
