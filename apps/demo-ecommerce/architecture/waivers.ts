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
      rule: 'runtime-entity-names-unique',
      target: '*',
      reason: 'known-findings.ts lists each finding, so a new one still fails.',
    },
    {
      rule: 'primitive-methods-used-once',
      target: '*',
      reason: 'known-findings.ts lists each finding, so a new one still fails.',
    },
    {
      rule: 'no-unused-primitive-methods',
      target: '*',
      reason: 'known-findings.ts lists each finding, so a new one still fails.',
    },
    {
      rule: 'mutation-react-on',
      target: 'primitive:cart.syncServerCart',
      reason: 'Its loader writes the server cart into cartState itself.',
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
