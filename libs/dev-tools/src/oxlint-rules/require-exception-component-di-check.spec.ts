import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const rule = require('./require-exception-component-di-check.cjs');

describe('require-exception-component-di-check', () => {
  it('generates distinct O(1) checks for renderComponent and errorComponent', async () => {
    const linter = new RuleLinter({
      fix: true,
      plugins: { local: { rules: { checked: rule } } },
      rules: { 'local/checked': 'error' },
    });
    const source = `
import { craftRoutes, craftRoute, ValidateCascadeRoutesFile } from '@craft-ts/core';
import { RouteError } from './route-error';
const { demoRoutes } = craftRoutes('demo', [craftRoute(':userId', {
  component: UserPage,
  errorComponent: { component: RouteError },
}, { USER_DISABLED: craftExceptionHandler(function* ({ renderComponent }) {
  return renderComponent({ loadComponent: () => import('./disabled') });
}) })]);
type _Check = ValidateCascadeRoutesFile<'Parent', Router, typeof demoRoutes>;
`;
    const result = linter.lintText(source, 'demo.routes.ts')[0];
    expect(
      result.output?.match(/RouteExceptionComponentCheckedDI</g),
    ).toHaveLength(2);
    expect(result.output).toContain("'DemoUserIdUserDisabledException'");
    expect(result.output).toContain("'Parent' | 'DemoUserIdParams'");
    expect(result.output).toContain('ComponentDepsOf<typeof RouteError>');
    expect(result.output).toContain(
      "ComponentDepsOf<(typeof import('./disabled'))['default']>",
    );
    expect(result.output).toMatch(/type ComponentDepsOf/);
  });

  it('adds its imports to a list that already ends with a comma', async () => {
    const linter = new RuleLinter({
      fix: true,
      plugins: { local: { rules: { checked: rule } } },
      rules: { 'local/checked': 'error' },
    });
    const source = `
import {
  craftRoute,
  craftRoutes,
  type ValidateCascadeRoutesFile,
} from '@craft-ts/core';
import { RouteError } from './route-error';
const { demoRoutes } = craftRoutes('demo', [craftRoute('page', {
  errorComponent: { component: RouteError },
})]);
type _Check = ValidateCascadeRoutesFile<never, Router, typeof demoRoutes>;
`;
    const result = linter.lintText(source, 'demo.routes.ts')[0];
    expect(result.output).toContain('type ComponentDepsOf');
    expect(result.output).not.toMatch(/,\s*,/);
  });
});
