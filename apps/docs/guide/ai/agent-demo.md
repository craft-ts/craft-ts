# Agent demo: from a user's report to a checked fix

This demo shows, on the e-commerce example (`apps/demo-ecommerce`), what
CraftTS gives an AI agent: a bug a person met in the
browser, found down to its line and checked against their own recording **without asking the person
anything after their report**.

It works because every piece speaks the same language — the name of a
primitive:

- at run time, each `state`, `query` and `mutation` has a stable address
  (`service:cart / state:cartLines`); the recorder stores its values, the
  interactions that changed them and every HTTP call with its
  request and answer;
- statically, the [graph](/guide/ai/mcp-tools#graph-mcp-craft-ts-graph-mcp)
  knows the same primitives — `checkoutPageView / craftComputed:totalLabel` —
  their file, their source and what they belong to;
- the replay runs the recording again on today's code and lets that code
  recompute the state, so the person's own session becomes the regression
  test of the fix.

Everything the agent does goes through the MCP tools of
`@craft-ts/log-mcp` and `@craft-ts/graph-mcp`. The demo ships a **scripted
agent** that calls them in the order a model would and decides with plain
rules, so the whole story runs without a model. In CI it runs every night or on
demand, not on each pull request. The last section plugs a real agent in its
place.

## The story

1. **A person meets the bug.** The week's promotion takes 20 % off pastries.
   She puts two croissants in her cart: the line says 4,80 €, but the summary
   of the cart and of the checkout says **3,84 €**. She confirms; the order
   costs **4,80 €**.
2. **She reports it.** She clicks **✦ Signaler à l’IA** (the overlay of
   [`provideSendContextToAi`](/guide/ai/send-context-webhook)), writes « Le
   récapitulatif annonçait 3,84 € pour mes deux croissants, la commande
   confirmée coûte 4,80 € », may point at the confirmation, and sends.
3. **The gateway links the report to its recording.** The overlay posts its
   payload to the demo's webhook. The payload carries the events of the
   recording it comes from; the gateway finds that recording in the log server
   and opens a resume request on it, with her words as its note — the same
   entry point as « Reprendre ici » in the debug-session dashboard.
4. **The agent finds the cause.** See [the investigation](#the-investigation).
5. **The bug is switched off.** In the demo, the bug is a switch of the dev
   server. The scripted agent turns it off in place of a fix: it modifies no
   code.
6. **Her recording checks the result.** Replayed with the switch off, her journey
   still goes through, and the checkout screen of the replay now shows
   4,80 € — the amount the server charged.

The bug itself is one line of `src/client/pricing.ts`: the cart total
discounts again a line whose unit price was already discounted, but only for a
promoted product taken more than once.

## The investigation

| Step                              | MCP tools                                       | What the scripted agent learns                                                                                                                            |
| --------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read the report                   | `resume.request`                                | The recording, the point she reported from, and her words: two amounts, 3,84 € and 4,80 €.                                                                |
| Find the server's truth           | `session.story`, `session.recordedCall`         | `POST /api/orders`, after the « confirm-order » click, answered `total: 4.8`: 4,80 € was charged, 3,84 € was only shown.                                  |
| Recompute from the recorded state | `session.target`, `session.recordedCall`        | Just before the click: route `/paiement`, cart `2 × croissant`, promotion −20 % on pastries. Applied once: 4,80 €. Applied twice: 3,84 €.                 |
| Locate the primitive              | `graph.search`, `graph.neighbors`, `graph.node` | From the route `ecommerce:paiement`, the computed total of the page is `checkoutPageView / craftComputed:totalLabel`; its source calls `pricing.total()`. |
| Measure the impact                | `graph.search`, `graph.node`                    | `cartPageView / craftComputed:subtotalLabel` calls the same helper: the cart shows the same wrong amount.                                                 |
| Read the cause                    | (the file at the graph's location, its import)  | `pricingOf().total` in `src/client/pricing.ts`, and in it the line that gives `promotedPrice` a value it already produced.                                |
| Answer in the session's thread    | `resume.say`                                    | The diagnosis appears beside the replay in the dashboard.                                                                                                 |
| Check her recording, switch off   | `sessions.replay` (+ the suite's runner)        | The journey replays with every click proven; the replayed checkout screen shows 4,80 €, never 3,84 €.                                                     |

Computed values are not recorded — only the state they are computed from. The
agent does not need them: the recorded state and the recorded server answer
are enough to tell which of the two amounts is right and what explains the
other one.

## Run it by hand

Start the log server, the shop with the demo turned on, and the dashboard,
each in its terminal, from the repository root:

```bash
npm run logs:server
CRAFT_AGENT_DEMO=1 npx nx serve demo-ecommerce --skipSync
npx vite --config apps/debug-session-dashboard/vite.config.ts
```

`CRAFT_AGENT_DEMO=1` mounts the **✦ Signaler à l’IA** launcher and turns the
bug on. Open [http://localhost:4204/produit/croissant](http://localhost:4204/produit/croissant),
add two croissants, go to the checkout, confirm, then report with the
launcher. Then let the scripted agent investigate the latest report:

```bash
npx nx run demo-ecommerce:agent-demo
```

It prints each step and the diagnosis. `--fix` then turns the bug's switch off,
without editing any code, and replays the recording to check the total:

```bash
npx nx run demo-ecommerce:agent-demo --fix
```

The dev server exposes the demo's switches and inbox:

| Route                 | Methods                 | Purpose                                                                         |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------- |
| `/__craft/agent-demo` | `GET`, `POST`           | Read or change the switches: `{ "overlay": true, "bugs": ["double-discount"] }` |
| `/__craft/ai-inbox`   | `GET`, `POST`, `DELETE` | The overlay's webhook: the reports and the recording each was linked to         |

The switches are written into each page the dev server serves and read when the
app starts: a change takes a reload, and a replay — which loads the app again —
runs the code as it is now.

## Run it as a test

The end-to-end test plays the whole story — the person in a browser of her
own, the report, the scripted agent, the switch and both replays:

```bash
npx playwright test --config apps/demo-ecommerce/playwright.config.ts agent-demo
```

It asserts the diagnosis (both primitives, `pricingOf().total`, the suspect
line), that the agent used only MCP tools, that the replay without the fix
still shows 3,84 € and that the replay with it shows 4,80 €.

## Plug a real agent

The scripted agent lives in `apps/demo-ecommerce/agent/`: `agent-tools.ts`
connects to the two MCP servers, `scripted-agent.ts` investigates,
`verify-fix.ts` replays. A coding agent such as Claude Code replaces the
scripted rules with its own reasoning and uses the same servers over stdio.
Register them in `.mcp.json` at the repository root:

```json
{
  "mcpServers": {
    "craft-logs": {
      "type": "stdio",
      "command": "sh",
      "args": [
        "-c",
        "npm --silent run build --workspace @craft-ts/log-mcp >&2 && exec node packages/log-mcp/dist/main.js"
      ],
      "env": { "LOG_SERVER_URL": "http://127.0.0.1:4319" }
    },
    "craft-graph": {
      "type": "stdio",
      "command": "npx",
      "args": ["tsx", "packages/graph-mcp/src/main.ts"],
      "env": {
        "CRAFT_GRAPH_ROOT": "apps/demo-ecommerce",
        "CRAFT_GRAPH_FILE": ".craft/craft-dependency-graph.json"
      }
    }
  }
}
```

The repository's `.mcp.json` already declares `craft-logs` (and
`craft-registry`, for the [live page](/guide/ai/dev-page)); add `craft-graph`.
Then, once the person has sent her report, ask the agent:

```text
A user reported a bug with « Signaler à l’IA ». Start with resume.request,
read the story and the recorded server calls of that session, find which
amount the server charged, then use the graph from the route the user was on
to locate the primitive that shows the wrong amount and the code behind it.
Fix it, then replay the session with sessions.replay.
```

The [guided resume skill](/guide/ai/guided-resume) goes further: from the same
resume request, the agent brings a live tab back to the reported point.

## Limits

- The bug is behind a switch so that the demo and its test are reproducible;
  the scripted agent locates the line, it does not edit it.
- The scripted agent's rules fit this kind of report — two amounts, one of them
  charged by an HTTP call. A real agent brings the general reasoning.
- The recording ends with the report itself. Its « Envoyer » cannot be replayed
  — the payload is never the same twice — so the replay may stop there, on the
  overlay's own state only. `verify-fix.ts` counts that stop as green when
  everything before it replayed, every click proven.
- The graph does not model plain helper functions such as `pricingOf`: the
  agent reaches them through the source of the primitive the graph names.
