import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEMO_ECOMMERCE_ROOT, type AgentTools, type Json } from './agent-tools';

/**
 * A scripted agent: the investigation a coding agent makes from a « Signaler
 * à l’IA » report, written down so that it runs without a model, in CI. It
 * calls the same MCP tools, in the order a model would, and decides with
 * plain rules where a model would reason. Each step leaves a line in the
 * transcript: what it asked, what it learnt.
 *
 * It knows nothing of the bug: it starts from the person's words (two
 * amounts), finds which one the server charged in the recording, recomputes
 * the right amount from the recorded state, then walks the graph from the
 * route the person was on to the primitive that shows the amount, and from
 * its source to the helper that computes it.
 */

export type TranscriptLine = Readonly<{
  step: string;
  tools: readonly string[];
  finding: string;
}>;

export type Diagnosis = Readonly<{
  requestId: string;
  sessionId: string;
  instruction: string;
  /** What the person saw against what the server charged. */
  symptom: Readonly<{
    shown: number;
    charged: number;
    call: string;
    callSequence: number;
    route: string;
    interaction: string;
  }>;
  /** The recorded state the amounts come from, and the explanation that fits both. */
  hypothesis: Readonly<{
    kind: 'promotion-applied-twice';
    percentOff: number;
    categoryId: string;
    lines: readonly Readonly<{
      productId: string;
      quantity: number;
      price: number;
      promoted: boolean;
    }>[];
    expectedTotal: number;
    doubledTotal: number;
  }>;
  /** The primitives that show the wrong amount, from the graph. */
  primitives: readonly Readonly<{
    id: string;
    label: string;
    owner: string;
    location: string;
    code: string;
  }>[];
  /** Where the wrong amount is computed. */
  cause: Readonly<{
    file: string;
    line: number;
    helper: string;
    code: string;
    /** The line that discounts a price already discounted, when the code shows one. */
    suspect?: Readonly<{ line: number; code: string }>;
  }>;
  summary: string;
  transcript: readonly TranscriptLine[];
}>;

type StoryStep = Readonly<{
  sequence: number;
  kind: string;
  label: string;
  detail?: Json;
}>;
type RecordedCall = Readonly<{
  sequence: number;
  call: string;
  response?: Readonly<{ status?: number; body?: unknown }>;
}>;
type GraphNode = Readonly<{
  id: string;
  kind: string;
  label: string;
  location?: string;
}>;
type GraphNodeDetail = Readonly<{
  node: GraphNode & { details?: Readonly<{ ownerId?: string }> };
  source?: Readonly<{ available: boolean; location: string; code: string }>;
}>;
type Product = Readonly<{
  id: string;
  kind: string;
  categoryId: string;
  price: number;
}>;
type Promotion = Readonly<{
  categoryId: string;
  percentOff: number;
  endsAt: string;
}>;

const CENT = 0.005;

export async function investigateLatestReport(
  tools: AgentTools,
  options: Readonly<{ appRoot?: string; requestId?: string }> = {},
): Promise<Diagnosis> {
  const appRoot = options.appRoot ?? DEMO_ECOMMERCE_ROOT;
  const transcript: TranscriptLine[] = [];
  const note = (step: string, used: readonly string[], finding: string) =>
    transcript.push({ step, tools: used, finding });

  // 1. The report: the gateway opened it as a resume request on its recording.
  const { request } = await tools.logs<{
    request: {
      id: string;
      sessionId: string;
      beforeSequence?: number;
      note?: string;
    } | null;
  }>(
    'resume.request',
    options.requestId ? { requestId: options.requestId } : {},
  );
  if (!request)
    throw new Error('No report yet: send one with « Signaler à l’IA ».');
  const instruction = request.note ?? '';
  const amounts = euroAmounts(instruction);
  if (amounts.length < 2)
    throw new Error(
      `The report names ${amounts.length} amount(s); two are needed to compare: « ${instruction} »`,
    );
  note(
    'Lire le signalement',
    ['resume.request'],
    `Session ${request.sessionId}, montants cités : ${amounts.map(euros).join(' et ')}.`,
  );

  // 2. What the person did, and what the server answered.
  const { steps } = await tools.logs<{ steps: readonly StoryStep[] }>(
    'session.story',
    { requestId: request.id, limit: 1_000 },
  );
  const callNames = [
    ...new Set(
      steps.filter((step) => step.kind === 'call').map((step) => step.label),
    ),
  ];
  const recorded: RecordedCall[] = [];
  const unanswered: string[] = [];
  for (const call of callNames) {
    // A call recorded without its answer (a tab closed on it) has nothing to tell.
    const answer = await tools
      .logs<RecordedCall>('session.recordedCall', {
        sessionId: request.sessionId,
        call,
      })
      .catch((error: unknown) => {
        unanswered.push(
          `${call}: ${error instanceof Error ? error.message : String(error)}`,
        );
        return undefined;
      });
    if (answer) recorded.push(answer);
  }
  recorded.sort((a, b) => a.sequence - b.sequence);
  const charging = recorded
    .map((call) => ({
      call,
      amount: amounts.find((amount) =>
        numbersIn(decode(call.response?.body)).some((value) =>
          near(value, amount),
        ),
      ),
    }))
    .filter(
      (match): match is { call: RecordedCall; amount: number } =>
        match.amount !== undefined,
    )
    .at(-1);
  if (!charging)
    throw new Error(
      `No recorded server answer carries one of the reported amounts (${amounts.join(', ')}). Unanswered: ${unanswered.join('; ') || 'none'}. Answers: ${JSON.stringify(recorded).slice(0, 2_000)}`,
    );
  const charged = charging.amount;
  const shown = amounts.find((amount) => !near(amount, charged));
  if (shown === undefined)
    throw new Error(
      `The report names only the charged amount, ${euros(charged)}.`,
    );
  const interaction = [...steps]
    .reverse()
    .find(
      (step) =>
        step.kind === 'interaction' && step.sequence < charging.call.sequence,
    );
  if (!interaction)
    throw new Error(`No interaction before ${charging.call.call}.`);
  note(
    'Trouver la vérité serveur',
    ['session.story', 'session.recordedCall'],
    `${charging.call.call} (événement ${charging.call.sequence}, après « ${interaction.label} ») a facturé ${euros(charged)} ; la page affichait ${euros(shown)}.`,
  );

  // 3. The state on screen just before the click: the cart, and the prices the page had.
  const target = await tools.logs<{ route: string; primitives: Json }>(
    'session.target',
    { sessionId: request.sessionId, beforeSequence: interaction.sequence },
  );
  const cartAddress = Object.keys(target.primitives).find((address) =>
    /state:cartLines$/.test(address),
  );
  const cart = cartAddress
    ? (target.primitives[cartAddress] as readonly {
        productId: string;
        quantity: number;
      }[])
    : [];
  const catalog = recorded
    .map((call) => decode(call.response?.body))
    .find(isCatalog);
  if (!catalog) throw new Error('No recorded answer gave the page its prices.');
  const promotion = catalog.promotion;
  const factor = 1 - promotion.percentOff / 100;
  const lines = cart.map((line) => {
    const product = catalog.products.find((item) => item.id === line.productId);
    if (!product)
      throw new Error(
        `Product ${line.productId} is not in the recorded catalog.`,
      );
    const promoted =
      product.kind === 'simple' && product.categoryId === promotion.categoryId;
    return {
      productId: line.productId,
      quantity: line.quantity,
      price: product.price,
      promoted,
    };
  });
  const expectedTotal = round(
    lines.reduce(
      (sum, line) =>
        sum + line.price * (line.promoted ? factor : 1) * line.quantity,
      0,
    ),
  );
  const doubledTotal = round(
    lines.reduce(
      (sum, line) =>
        sum +
        line.price * (line.promoted ? factor * factor : 1) * line.quantity,
      0,
    ),
  );
  if (!near(expectedTotal, charged) || !near(doubledTotal, shown))
    throw new Error(
      `The recorded state explains neither amount: once ${euros(expectedTotal)}, twice ${euros(doubledTotal)}.`,
    );
  note(
    'Recalculer depuis l’état enregistré',
    ['session.target'],
    `Route ${target.route}, panier ${lines.map((line) => `${line.quantity} × ${line.productId}`).join(', ')}, promotion −${promotion.percentOff} % sur « ${promotion.categoryId} » : ` +
      `appliquée une fois ${euros(expectedTotal)} (= facturé), deux fois ${euros(doubledTotal)} (= affiché).`,
  );

  // 4. The graph: from the route to the primitive that shows a total.
  const segment = target.route.split('/').filter(Boolean).at(-1) ?? '';
  const routeNode = (
    await tools.graph<{ nodes: readonly GraphNode[] }>('graph.search', {
      text: segment,
      kind: 'route',
    })
  ).nodes[0];
  if (!routeNode)
    throw new Error(`The graph has no route for ${target.route}.`);
  const around = await tools.graph<{ nodes: readonly GraphNode[] }>(
    'graph.neighbors',
    { id: routeNode.id, depth: 3, direction: 'out' },
  );
  const candidates = around.nodes.filter(
    (node) =>
      node.kind === 'primitive' && /^craftComputed:.*total/i.test(node.label),
  );
  const shownBy: {
    id: string;
    label: string;
    owner: string;
    location: string;
    code: string;
    helper: string;
  }[] = [];
  for (const candidate of candidates) {
    const detail = await tools.graph<GraphNodeDetail>('graph.node', {
      id: candidate.id,
      includeSource: true,
    });
    const helper = /yield\*\s+([\w$]+\.[\w$]+)\(/.exec(
      detail.source?.code ?? '',
    )?.[1];
    if (helper && detail.source)
      shownBy.push({
        id: candidate.id,
        label: candidate.label,
        owner: ownerOf(detail),
        location: detail.source.location,
        code: detail.source.code,
        helper,
      });
  }
  const symptom = shownBy[0];
  if (!symptom)
    throw new Error(`No computed total on ${target.route} in the graph.`);
  note(
    'Localiser la primitive',
    ['graph.search', 'graph.neighbors', 'graph.node'],
    `${routeNode.label} → ${symptom.owner} / ${symptom.label} (${symptom.location}) calcule l’affichage avec ${symptom.helper}().`,
  );

  // 5. Every primitive computed by the same helper shows the same wrong amount.
  const sameHelper = [symptom];
  const totals = await tools.graph<{ nodes: readonly GraphNode[] }>(
    'graph.search',
    { text: 'total', kind: 'primitive' },
  );
  for (const node of totals.nodes) {
    if (sameHelper.some((known) => known.id === node.id)) continue;
    const detail = await tools.graph<GraphNodeDetail>('graph.node', {
      id: node.id,
      includeSource: true,
    });
    if (detail.source?.code.includes(`${symptom.helper}(`))
      sameHelper.push({
        id: node.id,
        label: node.label,
        owner: ownerOf(detail),
        location: detail.source.location,
        code: detail.source.code,
        helper: symptom.helper,
      });
  }
  note(
    'Mesurer l’impact',
    ['graph.search', 'graph.node'],
    `${symptom.helper}() alimente ${sameHelper.map((item) => `${item.owner} / ${item.label}`).join(' et ')}.`,
  );

  // 6. The helper is a plain function, not a graph node: read it from the file
  // of the primitive, which holds it or imports it.
  const cause = locateHelper(appRoot, symptom.location, symptom.helper);
  note(
    'Lire la cause',
    ['lecture du fichier'],
    cause.suspect
      ? `${cause.file}:${cause.suspect.line} — ${cause.suspect.code.replace(/\s+/g, ' ').trim()}`
      : `${cause.file}:${cause.line} — ${cause.code.split('\n')[0]?.trim()}`,
  );

  const promotedLines = lines.filter((line) => line.promoted);
  const summary =
    `Le total affiché (${euros(shown)}) applique deux fois la promotion −${promotion.percentOff} % ` +
    `aux lignes en promotion (${promotedLines.map((line) => `${line.quantity} × ${line.productId}`).join(', ')}) ; le serveur a facturé ${euros(charged)}, ` +
    `le bon montant. Cause : ${cause.helper}() dans ${cause.file}:${cause.suspect?.line ?? cause.line}, lu par ${sameHelper.map((item) => `${item.owner} / ${item.label}`).join(' et ')}.`;
  // Once more if the log server dropped an idle connection under the request.
  await tools
    .logs('resume.say', { requestId: request.id, kind: 'done', text: summary })
    .catch(() =>
      tools.logs('resume.say', {
        requestId: request.id,
        kind: 'done',
        text: summary,
      }),
    );
  note('Répondre dans le fil de la session', ['resume.say'], summary);

  return {
    requestId: request.id,
    sessionId: request.sessionId,
    instruction,
    symptom: {
      shown,
      charged,
      call: charging.call.call,
      callSequence: charging.call.sequence,
      route: target.route,
      interaction: interaction.label,
    },
    hypothesis: {
      kind: 'promotion-applied-twice',
      percentOff: promotion.percentOff,
      categoryId: promotion.categoryId,
      lines,
      expectedTotal,
      doubledTotal,
    },
    primitives: sameHelper.map(
      ({ helper: _helper, ...primitive }) => primitive,
    ),
    cause,
    summary,
    transcript,
  };
}

/** `3,84 €`, `4.80€`, `12 €` in a text, in order. */
export function euroAmounts(text: string): number[] {
  return [...text.matchAll(/(\d+(?:[.,]\d{1,2})?)\s*€/g)].map((match) =>
    Number((match[1] ?? '').replace(',', '.')),
  );
}

function euros(value: number): string {
  return `${value.toFixed(2).replace('.', ',')} €`;
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < CENT;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The HTTP routes answer JSON text: read it as data. */
function decode(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function numbersIn(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (Array.isArray(value)) return value.flatMap(numbersIn);
  if (typeof value === 'object' && value !== null)
    return Object.values(value).flatMap(numbersIn);
  return [];
}

function isCatalog(
  value: unknown,
): value is { products: readonly Product[]; promotion: Promotion } {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as {
    products?: unknown;
    promotion?: { percentOff?: unknown };
  };
  return (
    Array.isArray(record.products) &&
    typeof record.promotion?.percentOff === 'number'
  );
}

function ownerOf(detail: GraphNodeDetail): string {
  return detail.node.details?.ownerId?.split(':').at(-1) ?? '?';
}

/**
 * Where `pricing.total` comes from: the variable is bound by a call
 * (`const pricing = pricingOf(…)`) whose function holds the `total` member. The
 * function is in the same file, or in the one that file imports it from.
 */
function locateHelper(
  appRoot: string,
  location: string,
  helper: string,
): Diagnosis['cause'] {
  const usedIn = location.replace(/:\d+(?:-\d+)?$/, '');
  const source = readFileSync(join(appRoot, usedIn), 'utf8');
  const [variable, member] = helper.split('.') as [string, string];
  const binding = source
    .split('\n')
    .map(
      (line) =>
        new RegExp(`\\b${variable}\\s*=\\s*([\\w$]+)\\(`).exec(line)?.[1],
    )
    .find(Boolean);
  if (!binding)
    throw new Error(`Cannot find how ${variable} is made in ${usedIn}.`);
  const importedFrom = new RegExp(
    `import\\s*\\{[^}]*\\b${binding}\\b[^}]*\\}\\s*from\\s*'(\\.[^']+)'`,
  ).exec(source)?.[1];
  const file = importedFrom
    ? join(dirname(usedIn), `${importedFrom}.ts`)
    : usedIn;
  const lines = readFileSync(join(appRoot, file), 'utf8').split('\n');
  const start = lines.findIndex((line) =>
    new RegExp(`function\\s+${binding}\\b`).test(line),
  );
  if (start < 0) throw new Error(`Cannot find function ${binding} in ${file}.`);
  const offset = lines
    .slice(start)
    .findIndex((line) => new RegExp(`\\b${member}\\s*:`).test(line));
  if (offset < 0) throw new Error(`Cannot find ${member} in ${binding}.`);
  const line = start + offset;
  const end = lines
    .slice(line)
    .findIndex((text, index) => index > 0 && /^\s{4}\},?$/.test(text));
  const body = lines.slice(line, end > 0 ? line + end + 1 : line + 1);
  const suspect = reappliedCall(body);
  return {
    file,
    line: line + 1,
    helper: `${binding}().${member}`,
    code: body.join('\n'),
    ...(suspect
      ? { suspect: { line: line + 1 + suspect.index, code: suspect.code } }
      : {}),
  };
}

/** The whole statement a line belongs to, when a formatter wrapped it. */
function statementAround(
  body: readonly string[],
  index: number,
): { index: number; code: string } {
  const continues = (text: string | undefined) => {
    const trimmed = text?.trim() ?? '';
    return (
      trimmed !== '' && !trimmed.startsWith('//') && !/[;{},]$/.test(trimmed)
    );
  };
  let first = index;
  while (first > 0 && continues(body[first - 1])) first -= 1;
  let last = index;
  while (last < body.length - 1 && continues(body[last])) last += 1;
  return { index: first, code: body.slice(first, last + 1).join('\n') };
}

/**
 * A value computed with a function, then given to that function again:
 * `const v = f(…)` followed by `f(… v …)`. The shape of a discount applied
 * twice, a conversion made twice, an escape done twice.
 */
function reappliedCall(
  body: readonly string[],
): { index: number; code: string } | undefined {
  for (const [index, text] of body.entries()) {
    const [, variable, fn] =
      /\b(?:const|let)\s+([\w$]+)\s*=\s*([\w$]+)\(/.exec(text) ?? [];
    if (!variable || !fn) continue;
    const again = body.findIndex(
      (later, laterIndex) =>
        laterIndex > index &&
        new RegExp(`\\b${fn}\\([^;]*\\b${variable}\\b`).test(later),
    );
    if (again >= 0) return statementAround(body, again);
  }
  return undefined;
}
