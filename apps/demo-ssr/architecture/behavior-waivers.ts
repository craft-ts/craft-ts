import { defineBehaviorWaivers } from '@craft-ts/dev-tools';
import { behaviorCatalog } from './behaviors.catalog';

/**
 * Behaviours left without a test on purpose, each with its reason:
 * `{ rule: 'behavior-unproven', target: '<id from behaviors.catalog.ts>', reason }`.
 *
 * A new behaviour arrives with its test or with an entry here. An entry whose
 * behaviour is gone fails the check: remove it with the code it excused.
 */
// `legacy-static` is a moved address: its guard redirects every visit, so the
// route never activates and the guard never lets anyone through. The redirect
// itself is tested in `app.routes.spec.ts`, `server.spec.ts` and Chromium.
const movedAddress =
  'every visit redirects to /static: it can never activate (tested as a redirect)';

export const behaviorWaiverList = defineBehaviorWaivers(behaviorCatalog, [
  {
    rule: 'behavior-unproven',
    target: 'route:ssr:legacy-static',
    reason: movedAddress,
  },
  {
    rule: 'behavior-unproven',
    target: 'guard:ssr:legacy-static.canActivate',
    reason: movedAddress,
  },
]);
