import { defineArchitectureWaivers } from '@craft-ts/dev-tools/architecture-graph';
import { architectureCatalog } from './catalog';

/**
 * Deliberate bypasses of the architecture rules, each with its reason.
 *
 * Review Attest lists every entry for a decision. A waiver that no longer
 * waives anything fails the check: remove it when the code it excused is gone.
 */
export const architectureWaiverList = defineArchitectureWaivers(
  architectureCatalog,
  [
    {
      rule: 'state-axis-schema-bound',
      target:
        'axis:apps/demo-with-server-function/src/client/demo.style.ts#buttonTone',
      reason:
        'Which button this is, written as a constant in the view: no data changes it.',
    },
    {
      rule: 'state-axis-schema-bound',
      target:
        'axis:apps/demo-with-server-function/src/client/demo.style.ts#linkTone',
      reason:
        'Which status-page link this is, written as a constant in the view: no data changes it.',
    },
  ],
);
