/**
 * The scripted agent from a terminal, on the demo you run by hand
 * (apps/docs/guide/ai/agent-demo.md):
 *
 *   npx nx run demo-ecommerce:agent-demo                 # diagnose the latest report
 *   npx nx run demo-ecommerce:agent-demo --fix           # then turn the bug off and replay
 *
 * Options: --app (http://localhost:4204), --log-server (http://127.0.0.1:4319),
 * --dashboard (http://localhost:4210/), --request <resume request id>.
 */
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { AGENT_DEMO_SWITCHES_PATH } from '../src/shared/agent-demo';
import { connectAgentTools } from './agent-tools';
import { investigateLatestReport } from './scripted-agent';
import { checkFixOnRecording } from './verify-fix';

const { values } = parseArgs({
  options: {
    app: { type: 'string', default: 'http://localhost:4204' },
    'log-server': { type: 'string', default: 'http://127.0.0.1:4319' },
    dashboard: { type: 'string', default: 'http://localhost:4210/' },
    request: { type: 'string' },
    fix: { type: 'boolean', default: false },
  },
});

const tools = await connectAgentTools({ logServerUrl: values['log-server'] });
try {
  const diagnosis = await investigateLatestReport(
    tools,
    values.request ? { requestId: values.request } : {},
  );
  console.log('\n# Enquête de l’agent scripté\n');
  for (const line of diagnosis.transcript)
    console.log(`- ${line.step} [${line.tools.join(', ')}]\n  ${line.finding}`);
  console.log(
    `\n# Diagnostic\n\n${diagnosis.summary}\n\n${diagnosis.cause.file}:${diagnosis.cause.suspect?.line ?? diagnosis.cause.line}\n${diagnosis.cause.suspect?.code.trim() ?? diagnosis.cause.code}\n`,
  );
  if (values.fix) {
    // The fix of the demo is its switch: a real agent edits the line above instead.
    await fetch(new URL(AGENT_DEMO_SWITCHES_PATH, values.app), {
      method: 'POST',
      body: JSON.stringify({ bugs: [] }),
    });
    const browser = await chromium.launch();
    try {
      const check = await checkFixOnRecording(tools, diagnosis, {
        context: await browser.newContext(),
        dashboardUrl: values.dashboard,
        marker: /À régler au comptoir/,
      });
      console.log('# Replay de la session après correctif\n');
      console.log(
        `- parcours rejoué jusqu’au signalement : ${check.journeyReplays ? 'oui' : 'non'}${check.stoppedOnReport ? ' (arrêt sur l’envoi du signalement lui-même)' : ''}`,
      );
      console.log(
        `- l’écran de paiement rejoué montre le montant facturé : ${check.showsChargedAmount ? 'oui' : 'non'}`,
      );
      console.log(
        `- il montre encore le montant signalé : ${check.showsReportedAmount ? 'oui' : 'non'}`,
      );
      process.exitCode =
        check.journeyReplays &&
        check.showsChargedAmount &&
        !check.showsReportedAmount
          ? 0
          : 1;
    } finally {
      await browser.close();
    }
  }
} catch (error) {
  console.error(
    `\nL’agent scripté s’est arrêté : ${error instanceof Error ? error.message : String(error)}\n` +
      `Vérifiez que le log server (${values['log-server']}) et l’app (${values.app}) tournent, et qu’un signalement a été envoyé (guide/ai/agent-demo).`,
  );
  process.exitCode = 1;
} finally {
  await tools.close();
}
