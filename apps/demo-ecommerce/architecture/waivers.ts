import { defineArchitectureWaivers } from '@craft-ts/dev-tools';
import { architectureCatalog } from './catalog';

/**
 * Bypasses of the architecture rules, each with its reason.
 *
 * A waiver that no longer waives anything fails the check: remove it when the
 * code it excused is gone.
 */
export const architectureWaiverList = defineArchitectureWaivers(
  architectureCatalog,
  [
    {
      rule: 'mutation-react-on',
      target: 'primitive:cart.syncServerCart',
      reason: 'Its loader writes the server cart into cartState itself.',
    },
    {
      rule: 'mutation-react-on',
      target: 'primitive:session.signOutProcess',
      reason:
        'A sign-out: its loader closes the session itself, and no query is made stale.',
    },
    {
      rule: 'mutation-react-on',
      target: 'primitive:storefrontView.placeOrderProcess',
      reason:
        'Its loader empties the cart itself; the next page reads the catalogue again.',
    },
    {
      rule: 'mutation-react-on',
      target: 'primitive:aiSendContextChatState.sendContextToAi',
      reason:
        "The AI chat's own mutation is the framework's: the shop has no query to refresh after it.",
    },
    {
      rule: 'style-only-design-system',
      target: '*',
      reason:
        'The shop is still styled by app.css. Remove once it uses the design system.',
    },
    {
      rule: 'no-global-stylesheet',
      target: '*',
      reason:
        'The shop is still styled by app.css. Remove once it uses the design system.',
    },
    {
      rule: 'folder-layout-placement',
      target: '*',
      reason:
        'The app is split into client, server and shared, not into the folder layout.',
    },
  ],
);
