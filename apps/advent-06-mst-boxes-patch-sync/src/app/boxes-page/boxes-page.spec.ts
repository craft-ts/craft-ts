// @vitest-environment jsdom
import {
  craftComponent,
  headingRoot,
  mountCraftComponent,
} from '@craft-ts/component';
import {
  CraftInjector,
  createCorrelationIdService,
  provideCorrelationIdService,
  provideCraftRandomRuntime,
  provideCraftRouter,
  withProviders,
} from '@craft-ts/core';
import {
  ɵsetDebugSessionRecorderLookup,
  type ɵDebugSessionEventDetails,
} from '@craft-ts/core/internal';
// eslint-disable-next-line @nx/enforce-module-boundaries -- Test the real replay engine without exposing it through the public package.
import { createReplayController } from '../../../../../libs/ai/src/lib/debug-session-replay';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createCraftStream,
  ignoreElements,
  merge,
  tap,
  type StreamSink,
} from '@craft-ts/stream';
import {
  providePatchTransport,
  type PatchBatch,
  type PatchTransportApi,
} from '../patch-transport';
import { BoxesPage } from './boxes-page';

/**
 * Upstream `server.js` in memory: `broadcast(sender, message)` forwards a
 * message to every connection but the sender. Each `connect()` is one tab.
 */
function memoryHub() {
  const connections = new Map<symbol, Set<StreamSink<PatchBatch>>>();
  const relayed: PatchBatch[] = [];
  const broadcast = (sender: symbol, patches: PatchBatch) => {
    // The wire carries JSON: what arrives is a copy.
    const message: PatchBatch = JSON.parse(JSON.stringify(patches));
    relayed.push(message);
    for (const [id, sinks] of connections) {
      if (id !== sender) for (const sink of sinks) sink.next(message);
    }
  };
  return {
    relayed: (): readonly PatchBatch[] => relayed,
    /** A message from a client that is not one of the tabs. */
    inject: (patches: PatchBatch) => broadcast(Symbol('other'), patches),
    connect(): PatchTransportApi {
      const id = Symbol('tab');
      const sinks = new Set<StreamSink<PatchBatch>>();
      connections.set(id, sinks);
      return {
        link: (outgoing) =>
          merge(
            createCraftStream<PatchBatch>((_context, sink) => {
              sinks.add(sink);
              return { unsubscribe: () => sinks.delete(sink) };
            }),
            outgoing.pipe(
              tap((patches) => broadcast(id, patches)),
              ignoreElements(),
            ),
          ),
      };
    },
  };
}

let hub: ReturnType<typeof memoryHub>;
let mounted: { destroy(): void }[] = [];
let ids = 0;

/** One browser tab: the page, connected to the relay through its own wire. */
const tabComponent = (name: string) =>
  craftComponent(name, () => headingRoot([BoxesPage()])).pipe(
    withProviders(() => [providePatchTransport(() => hub.connect())]),
  );
const TABS = { TabA: tabComponent('TabA'), TabB: tabComponent('TabB') };

function openTab(name: keyof typeof TABS) {
  const host = document.createElement('div');
  document.body.append(host);
  mounted.push(
    mountCraftComponent(TABS[name], host, CraftTestBed.inject(CraftInjector)),
  );
  CraftTestBed.tick();
  return tab(host);
}

function tab(host: HTMLElement) {
  const boxes = () => [
    ...host.querySelectorAll<HTMLButtonElement>('[data-testid="box"]'),
  ];
  const box = (name: string) => {
    const found = boxes().find((node) => node.textContent?.trim() === name);
    expect(found, `box ${name}`).toBeTruthy();
    return found ?? host;
  };
  const position = (name: string) => {
    const style = box(name).style;
    return [
      style.getPropertyValue('--mstBox-x'),
      style.getPropertyValue('--mstBox-y'),
    ];
  };
  const dispatch = (target: Element, event: Event) => {
    target.dispatchEvent(event);
    CraftTestBed.tick();
  };
  const pointer = (type: string, x: number, y: number) =>
    new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
  return {
    names: () => boxes().map((node) => node.textContent?.trim()),
    selected: () =>
      boxes()
        .filter((node) => node.getAttribute('data-boxLook') === 'selected')
        .map((node) => node.textContent?.trim()),
    arrows: () => host.querySelectorAll('[data-testid="arrow"]').length,
    position,
    caption: () =>
      host.querySelector<HTMLInputElement>('[data-craft-name="caption"]'),
    summary: () =>
      host.querySelector('[data-testid="journal-summary"]')?.textContent,
    journal: () =>
      [...host.querySelectorAll('[data-testid="journal-entry"]')].map(
        (node) => node.textContent ?? '',
      ),
    click: (name: string) => dispatch(box(name), new MouseEvent('click')),
    /** Pointer down on a box, then one move per point: a drag. */
    drag(name: string, steps: readonly (readonly [number, number])[]) {
      const target = box(name);
      dispatch(target, pointer('pointerdown', 0, 0));
      for (const [x, y] of steps)
        dispatch(target, pointer('pointermove', x, y));
      const [x, y] = steps.at(-1) ?? [0, 0];
      dispatch(target, pointer('pointerup', x, y));
    },
    clickCanvas(options: MouseEventInit) {
      const surface = host.querySelector('[data-craft-name="canvasSurface"]');
      expect(surface).toBeTruthy();
      if (surface) dispatch(surface, new MouseEvent('click', options));
    },
    rename(value: string) {
      const input = host.querySelector<HTMLInputElement>(
        '[data-craft-name="caption"]',
      );
      expect(input).toBeTruthy();
      if (!input) return;
      input.value = value;
      dispatch(input, new Event('input', { bubbles: true }));
    },
    /** Two clicks dispatched in the same task, before any change detection. */
    clickTwice(first: string, second: string) {
      const [one, two] = [box(first), box(second)];
      one.dispatchEvent(new MouseEvent('click'));
      two.dispatchEvent(new MouseEvent('click'));
      CraftTestBed.tick();
    },
    generate() {
      const button = host.querySelector('[data-craft-name="generate"]');
      if (button) dispatch(button, new MouseEvent('click', { bubbles: true }));
    },
  };
}

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  hub = memoryHub();
  ids = 0;
  let seed = 1;
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftRouter([]),
      provideCorrelationIdService(createCorrelationIdService()),
      provideCraftRandomRuntime({
        next: () => (seed = (seed * 9301 + 49297) % 233280) / 233280,
        uuid: () => `uuid-${++ids}`,
      }),
    ],
  });
});

afterEach(() => {
  for (const instance of mounted) instance.destroy();
  mounted = [];
  document.body.replaceChildren();
});

describe('BoxesPage, two tabs on one relay', () => {
  it('starts with upstream’s Rotterdam → Bratislava', () => {
    const a = openTab('TabA');
    expect(a.names()).toEqual(['Rotterdam', 'Bratislava']);
    expect(a.position('Rotterdam')).toEqual(['100px', '100px']);
    expect(a.arrows()).toBe(1);
    expect(a.summary()).toBe('0 envoyé(s) · 0 reçu(s)');
  });

  it('captures the drop but cannot prove the live patch sequence by replaying the recorded gesture', async () => {
    const source = openTab('TabA');
    const peer = openTab('TabB');
    const gestures: ɵDebugSessionEventDetails[] = [];
    ɵsetDebugSessionRecorderLookup(() => ({
      activeClip: {},
      elapsedTime: () => 0,
      capture(kind, phase, details) {
        if (kind === 'gesture' && phase === 'emitted' && details)
          gestures.push(details);
        return undefined;
      },
    }));
    try {
      source.drag('Rotterdam', [
        [10, 0],
        [30, 5],
        [60, 40],
      ]);
      expect(peer.position('Rotterdam')).toEqual(['160px', '140px']);
      expect(hub.relayed()).toHaveLength(3);
    } finally {
      ɵsetDebugSessionRecorderLookup(() => null);
    }
    expect(gestures.map(({ name }) => name)).toEqual(['gesture:drop']);

    const [drop] = gestures;
    const warnings: string[] = [];
    const replay = createReplayController(
      {
        format: 'craft-debug-session',
        version: 8,
        startUrl: window.location.href,
        exportedAt: 1,
        truncated: false,
        clips: [],
        events: [
          {
            ...drop,
            id: 'drop',
            sequence: 1,
            timestamp: 1,
            kind: 'gesture',
            phase: 'emitted',
          },
        ],
      },
      {
        mode: 'interaction',
        settleTimeoutMs: 50,
        observedEvents: () => [],
        invokeRecordedMethod: () => undefined,
        onWarning: (message) => warnings.push(message),
      },
    );
    try {
      await replay.step();
      expect(replay.index()).toBe(1);
      expect(warnings).toContain(
        '[Interaction non prouvée] Geste drop rejoué par invocation, sans ses gestionnaires.',
      );
      expect(hub.relayed()).toHaveLength(3); // Replay did not run the pointer handlers again.
    } finally {
      replay.stop();
    }
  });

  it('streams every drag step to the other tab, which sends nothing back', () => {
    const a = openTab('TabA');
    const b = openTab('TabB');

    a.drag('Rotterdam', [
      [10, 0],
      [30, 5],
      [60, 40],
    ]);

    expect(a.position('Rotterdam')).toEqual(['160px', '140px']);
    expect(b.position('Rotterdam')).toEqual(['160px', '140px']);
    // One message per pointer move; the drop lands where the last move did.
    expect(hub.relayed()).toHaveLength(3);
    expect(hub.relayed()[0]).toEqual([
      {
        op: 'replace',
        path: '/boxes/ce9131ee-f528-4952-a012-543780c5e66d/x',
        value: 110,
      },
    ]);
    expect(a.summary()).toBe('3 envoyé(s) · 0 reçu(s)');
    // No echo: B applied three messages and broadcast none of them.
    expect(b.summary()).toBe('0 envoyé(s) · 3 reçu(s)');
    expect(b.journal()[0]).toContain('↓ reçu');
    expect(b.journal()[0]).toContain('/y 140');
  });

  it('shares the selection and the caption, like upstream’s single store', () => {
    const a = openTab('TabA');
    const b = openTab('TabB');
    expect(a.caption()).toBeNull();

    a.click('Bratislava');
    expect(a.selected()).toEqual(['Bratislava']);
    expect(b.selected()).toEqual(['Bratislava']);
    expect(b.caption()?.value).toBe('Bratislava');

    b.rename('Wien');
    expect(a.names()).toEqual(['Rotterdam', 'Wien']);
    expect(a.caption()?.value).toBe('Wien');

    a.clickCanvas({ bubbles: true });
    expect(b.selected()).toEqual([]);
    expect(b.caption()).toBeNull();
  });

  it('Ctrl + click creates a box linked to the selection, in both tabs', () => {
    const a = openTab('TabA');
    const b = openTab('TabB');
    a.click('Rotterdam');

    a.clickCanvas({ bubbles: true, ctrlKey: true, clientX: 300, clientY: 400 });

    expect(b.names()).toEqual(['Rotterdam', 'Bratislava', 'Hi.']);
    expect(b.position('Hi.')).toEqual(['250px', '380px']);
    expect(b.selected()).toEqual(['Hi.']);
    expect(b.arrows()).toBe(2);
    // One action, one message: add the box, add the arrow, select it.
    expect(
      hub
        .relayed()
        .at(-1)
        ?.map(({ op, path }) => `${op} ${path}`),
    ).toEqual(['add /boxes/uuid-1', 'add /arrows/1', 'replace /selection']);
  });

  it('broadcasts every action, even two in the same task', () => {
    const a = openTab('TabA');
    const b = openTab('TabB');

    a.clickTwice('Rotterdam', 'Bratislava');

    expect(hub.relayed().map((message) => message[0])).toEqual([
      {
        op: 'replace',
        path: '/selection',
        value: 'ce9131ee-f528-4952-a012-543780c5e66d',
      },
      {
        op: 'replace',
        path: '/selection',
        value: '14194d76-aa31-45c5-a00c-104cc550430f',
      },
    ]);
    expect(b.selected()).toEqual(['Bratislava']);
  });

  it('sends generateStuff(20) as one batch of forty patches', () => {
    const a = openTab('TabA');
    const b = openTab('TabB');

    a.generate();

    expect(b.names()).toHaveLength(22);
    expect(b.arrows()).toBe(21);
    expect(hub.relayed()).toHaveLength(1);
    expect(hub.relayed()[0]).toHaveLength(40);
    expect(b.journal()[0]).toContain('… 37 autres patchs');
  });

  it('ignores a message that does not fit the model, and keeps listening', () => {
    const b = openTab('TabB');

    hub.inject([
      {
        op: 'replace',
        path: '/boxes/ce9131ee-f528-4952-a012-543780c5e66d/x',
        value: 'far',
      },
    ]);
    CraftTestBed.tick();
    expect(b.position('Rotterdam')).toEqual(['100px', '100px']);

    hub.inject([
      {
        op: 'replace',
        path: '/boxes/ce9131ee-f528-4952-a012-543780c5e66d/x',
        value: 400,
      },
    ]);
    CraftTestBed.tick();
    expect(b.position('Rotterdam')).toEqual(['400px', '100px']);
    expect(b.summary()).toBe('0 envoyé(s) · 2 reçu(s)');
  });
});
