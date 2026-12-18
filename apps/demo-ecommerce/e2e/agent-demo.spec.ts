import type { Page } from '@playwright/test';
import { connectAgentTools, type AgentTools } from '../agent/agent-tools';
import { investigateLatestReport } from '../agent/scripted-agent';
import { checkFixOnRecording } from '../agent/verify-fix';
import {
  AGENT_DEMO_INBOX_PATH,
  AGENT_DEMO_SWITCHES_PATH,
  type AgentDemoSwitches,
} from '../src/shared/agent-demo';
import { test, craftSession, expect } from './fixtures';
import { archiveSettled, archivedSince, harness } from './golden-helpers';

/**
 * The agent demo, end to end (apps/docs/guide/ai/agent-demo.md): a person
 * meets a bug, reports it with the overlay, a scripted agent finds its cause
 * with the MCP tools a coding agent uses, the fix is applied, and the
 * person's own recording, replayed, proves it.
 */
type InboxEntry = {
  report: { instruction: string; selectedElements: unknown[] };
  link?: {
    status: string;
    requestId?: string;
    sessionId?: string;
    reason?: string;
  };
};

async function setSwitches(
  app: string,
  switches: Partial<AgentDemoSwitches>,
): Promise<AgentDemoSwitches> {
  const response = await fetch(`${app}${AGENT_DEMO_SWITCHES_PATH}`, {
    method: 'POST',
    body: JSON.stringify(switches),
  });
  return (await response.json()) as AgentDemoSwitches;
}

/** The screen the person reported on, told by a text only it shows. */
const CHECKOUT_SCREEN = /À régler au comptoir/;

async function buyTwoCroissants(page: Page): Promise<void> {
  await page.goto('/produit/croissant');
  await page.getByRole('button', { name: /Ajouter au panier/ }).click();
  await page.getByRole('button', { name: 'Ajouter un exemplaire' }).click();
  await expect(
    page.getByRole('link', { name: /Panier, 2 article/ }),
  ).toBeVisible();
  await page.getByRole('link', { name: /Panier/ }).click();
  await page.getByRole('link', { name: /Passer commande/ }).click();
}

test.describe('démo agent : une remise appliquée deux fois', () => {
  let tools: AgentTools;
  let app: string;

  test.beforeAll(async ({ baseURL }) => {
    const origins = harness(baseURL);
    app = origins.app;
    tools = await connectAgentTools({ logServerUrl: origins.server });
  });

  test.afterAll(async () => {
    await setSwitches(app, { overlay: false, bugs: [] });
    await tools?.close();
  });

  // Désactivé : l'agent scripté retrouve l'appel facturé par son nom de server
  // function (`ecommerce.checkout`, via `session.story` et
  // `session.recordedCall`) ; l'app n'en a plus, l'appel est POST /api/orders.
  // réactivé par la PR F (recettes HTTP de libs/ai)
  test.fixme(
    'reproduire, signaler, diagnostiquer, corriger, rejouer',
    {
      // The app records on its own; the test reads that recording, it keeps no history.
      annotation: craftSession({
        id: 'agent.double-discount',
        capture: 'none',
      }),
    },
    async ({ baseURL, craftSessions }, testInfo) => {
      test.setTimeout(300_000);
      const { server, dashboard } = harness(baseURL);
      await setSwitches(app, { overlay: true, bugs: ['double-discount'] });
      await fetch(`${app}${AGENT_DEMO_INBOX_PATH}`, { method: 'DELETE' });

      // 1. Reproduire : une personne prend deux croissants en promotion. Le
      //    récapitulatif annonce 3,84 €, la commande en coûte 4,80 €.
      const startedAt = new Date().toISOString();
      const person = await craftSessions.newContext({ baseURL });
      const page = await person.newPage();
      await test.step('une personne rencontre le bug', async () => {
        await buyTwoCroissants(page);
        await expect(
          page.getByRole('listitem').filter({ hasText: '2 × Croissant' }),
        ).toContainText('4,80 €');
        await expect(page.getByRole('complementary')).toContainText('3,84 €');
        // She reads the summary before confirming, as a person does: the replay
        // keeps a picture of a screen the recording stayed on for a moment.
        await page.waitForTimeout(1_500);
        await page
          .getByRole('button', { name: 'Confirmer la commande' })
          .click();
        await expect(page.getByText(/^Commande .* · 4,80\s€/)).toBeVisible();
      });

      // 2. Capturer : elle le signale avec l'overlay, l'écran de confirmation sélectionné.
      await test.step('elle envoie le contexte à l’agent', async () => {
        await page
          .getByRole('button', { name: 'Open the AI Signaler à l’IA chat' })
          .click();
        await page
          .getByLabel('Instruction')
          .fill(
            'Le récapitulatif annonçait 3,84 € pour mes deux croissants, la commande confirmée coûte 4,80 €.',
          );
        await page.getByRole('button', { name: '+ Select an element' }).click();
        await page.getByText(/^Commande .* · 4,80\s€/).click();
        await expect(
          page
            .getByRole('list', { name: 'Selected elements' })
            .getByRole('listitem'),
        ).toHaveCount(1);
        await page.getByRole('button', { name: 'Envoyer à l’agent' }).click();
      });
      // The gateway links the report to its recording and opens a resume request on it.
      let entry: InboxEntry | undefined;
      await expect
        .poll(
          async () => {
            const inbox = (await (
              await fetch(`${app}${AGENT_DEMO_INBOX_PATH}`)
            ).json()) as { reports: InboxEntry[] };
            entry = inbox.reports.at(-1);
            return entry?.link?.status;
          },
          { timeout: 20_000 },
        )
        .toBe('linked');
      expect(entry!.report.selectedElements).toHaveLength(1);
      // The person closes the tab: the recording is complete, ready to replay.
      await page.waitForLoadState('networkidle');
      await archiveSettled(server, app, startedAt);
      await page.close({ runBeforeUnload: true });
      await expect.poll(() => person.pages().length).toBe(0);
      await person.close();
      const sessionId = await archivedSince(server, app, startedAt);
      expect(sessionId).toBe(entry!.link!.sessionId);

      // 3. Diagnostiquer : l'agent scripté part de la demande de reprise.
      const diagnosis = await test.step('l’agent scripté trouve la cause', () =>
        investigateLatestReport(tools, { requestId: entry!.link!.requestId! }));
      await testInfo.attach('diagnosis.json', {
        body: JSON.stringify(diagnosis, null, 2),
        contentType: 'application/json',
      });
      // The investigation as the demo tells it.
      console.info(
        diagnosis.transcript
          .map(
            (line) =>
              `[agent] ${line.step} (${line.tools.join(', ')}) — ${line.finding}`,
          )
          .join('\n'),
      );
      expect(diagnosis.symptom).toMatchObject({
        shown: 3.84,
        charged: 4.8,
        call: 'ecommerce.checkout',
        route: '/paiement',
      });
      expect(diagnosis.hypothesis).toMatchObject({
        kind: 'promotion-applied-twice',
        percentOff: 20,
        expectedTotal: 4.8,
        doubledTotal: 3.84,
      });
      expect(
        diagnosis.primitives.map(
          (primitive) => `${primitive.owner} / ${primitive.label}`,
        ),
      ).toEqual([
        'checkoutPageView / craftComputed:totalLabel',
        'cartPageView / craftComputed:subtotalLabel',
      ]);
      expect(diagnosis.cause).toMatchObject({
        file: 'src/client/store-pages.ts',
        helper: 'pricingOf().total',
      });
      expect(diagnosis.cause.suspect?.code).toContain(
        "hasAgentDemoBug('double-discount')",
      );
      // Every tool it used is an MCP tool a coding agent has.
      expect(new Set(tools.calls.map((call) => call.tool))).toEqual(
        new Set([
          'resume.request',
          'session.story',
          'session.recordedCall',
          'session.target',
          'graph.status',
          'graph.search',
          'graph.neighbors',
          'graph.node',
          'resume.say',
        ]),
      );

      // 4. Sans correctif, le replay de l'enregistrement reproduit le bug, sans la personne.
      const replay = async (title: string) =>
        test.step(title, async () => {
          const context = await craftSessions.newContext();
          try {
            return await checkFixOnRecording(tools, diagnosis, {
              context,
              dashboardUrl: dashboard,
              marker: CHECKOUT_SCREEN,
            });
          } finally {
            await context.close();
          }
        });
      const before = await replay('le replay reproduit le bug');
      await testInfo.attach('replay-before.json', {
        body: JSON.stringify(before, null, 2),
        contentType: 'application/json',
      });
      // The whole journey replays; the replay stops on the report's own send at most.
      expect(before.journeyReplays, JSON.stringify(before.suite)).toBe(true);
      expect(before.showsReportedAmount, before.moments.join('\n')).toBe(true);

      // 5. Corriger (le flag), puis 6. rejouer la même session : verte, et juste.
      expect(await setSwitches(app, { bugs: [] })).toMatchObject({ bugs: [] });
      const after = await replay('le replay prouve le correctif');
      await testInfo.attach('replay-after.json', {
        body: JSON.stringify(after, null, 2),
        contentType: 'application/json',
      });
      expect(after.journeyReplays, JSON.stringify(after.suite)).toBe(true);
      expect(after.showsReportedAmount, after.moments.join('\n')).toBe(false);
      expect(after.showsChargedAmount, after.moments.join('\n')).toBe(true);
      console.info(
        `[agent] replay before the fix: ${before.suite.results.map((result) => result.status).join(', ')}${before.stoppedOnReport ? ' (on the report’s own send)' : ''}, checkout shows the reported amount; after: ${after.suite.results.map((result) => result.status).join(', ')}${after.stoppedOnReport ? ' (on the report’s own send)' : ''}, checkout shows the charged amount.`,
      );
    },
  );
});
