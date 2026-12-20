import { defineBehaviorWaivers } from '@craft-ts/dev-tools/behavior-catalog';
import { behaviorCatalog } from './behaviors.catalog';

/**
 * Behaviours left without a test on purpose, each with its reason:
 * `{ rule: 'behavior-unproven', target: '<id from behaviors.catalog.ts>', reason }`.
 *
 * A new behaviour arrives with its test or with an entry here. An entry whose
 * behaviour is gone fails the check: remove it with the code it excused.
 */
export const behaviorWaiverList = defineBehaviorWaivers(behaviorCatalog, [
  {
    rule: 'behavior-unproven',
    target: 'mutation:todoService.updateTodos#success',
    reason:
      'Draft service translated from a spec: no route mounts it, so no user can trigger it yet. Prove it with the page that will use it.',
  },
  {
    rule: 'behavior-unproven',
    target: 'layout-stable:dispatchReceipt.dispatchOrder#loading',
    reason:
      'Mesuré à CLS 0.0022 : la cellule de dispatch remplace le bouton par deux lignes empilées. À corriger en réservant la place, puis lever la dérogation.',
  },
  {
    rule: 'behavior-unproven',
    target: 'layout-stable:loadingExport.orderExport#loading',
    reason:
      'Mesuré à CLS 0.0049 : les détails CSV arrivent sous la progression et la carte grandit. À corriger en réservant la place, puis lever la dérogation.',
  },
  {
    rule: 'behavior-unproven',
    target: 'layout-stable:loadingExport.orderExport#reloading',
    reason:
      "Phase inatteignable : asyncProcess n'a pas de preservePreviousValue, le reloading n'est jamais affiché.",
  },
  ...[
    'pendingNodeDemo.usersComponentPendingNodeDemo',
    'pendingNodeExceptionDemo.issue',
    'EffectPeople.people',
  ].flatMap((site) =>
    ['loading', 'reloading'].map((phase) => ({
      rule: 'behavior-unproven' as const,
      target: `layout-stable:${site}#${phase}`,
      reason: 'Dérogation temporaire hors loading-lab : preuve CLS à écrire.',
    })),
  ),
]);
