// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  a,
  button,
  craftComponent,
  div,
  h2,
  img,
  input,
  label,
  mountCraftComponent,
  p,
  section,
  span,
} from '@craft-ts/component';
import { craftService, withProviders } from '@craft-ts/core';
import { ɵgetCraftRootDefaultProviders } from '@craft-ts/core/internal';
import { createCraftChildInjector, CraftInjector } from './host-runtime';
import { provideSendContextToAi } from './send-context-to-ai';
import { captureAiDomStyles } from './ai-dom-capture';
import { createSendContextToAiBuffer } from './send-context-buffer';
import {
  buildSendContextWebhookPayload,
  DEFAULT_SEND_CONTEXT_PROMPT_OPTIONS,
} from './send-context-prompt';

const PRIVATE_TEXTS = [
  'Marie Dupont',
  '12 rue des Lilas',
  'typed-iban-FR76',
  'Your street',
  'tooltip-diagnosis',
  'photo-of-Marie',
  'query-value-42',
  'data-value-77',
  'jane.doe@example.com',
  'Sensitive heading',
  'Sensitive action',
];

const KEPT_TEXTS = [
  'Delivery address',
  'Street label',
  'Confirm order',
  'data-craft-name="orderCard"',
  'data-testid="order-card"',
  'order-class',
];

let sequence = 0;

/** Mounts an order card, selects it with the context menu and opens the chat. */
function selectOrderCard(options: { captureTextContent?: boolean } = {}) {
  sequence += 1;
  const { MaskHostView, provideMaskHostView } = craftService(
    { name: 'maskHostView', providedIn: 'toProvide' },
    function* () {
      // Nothing to expose.
    },
  );
  const component = craftComponent(`MaskHost${sequence}`, function* () {
    yield* MaskHostView();
    return div(
      'orderCard',
      {
        class: 'order-card order-class',
        'data-testid': 'order-card',
        'data-customer': 'data-value-77',
      },
      [
        h2({}, 'Delivery address'),
        p({ title: 'tooltip-diagnosis' }, 'Marie Dupont, 12 rue des Lilas'),
        label({}, [
          'Street label',
          input('maskStreet', {
            value: 'typed-iban-FR76',
            placeholder: 'Your street',
          }),
        ]),
        img({ alt: 'photo-of-Marie', src: '/p.png?owner=query-value-42' }),
        a({ href: '/orders?ref=query-value-42' }, 'jane.doe@example.com'),
        button('maskConfirm', { type: 'button' }, 'Confirm order'),
        section({ class: 'private-area' }, [
          h2({}, 'Sensitive heading'),
          button('maskSensitive', { type: 'button' }, 'Sensitive action'),
        ]),
        span({ class: 'twin' }, 'first twin'),
        span({ class: 'twin' }, 'other twin'),
      ],
    );
  }).pipe(withProviders(() => [provideMaskHostView()]));

  const parent = createCraftChildInjector(
    [
      ...ɵgetCraftRootDefaultProviders(),
      ...provideSendContextToAi({ recording: true, ...options }),
    ],
    CraftInjector.NULL,
    `SendContextMaskRoot${sequence}`,
  );
  const host = document.createElement('div');
  document.body.append(host);
  const mounted = mountCraftComponent(component, host, parent);

  // The renderer keeps `data-craft-*` for itself: the mark is set on the DOM.
  host.querySelector('.private-area')!.setAttribute('data-craft-sensitive', '');

  const rightClick = (element: Element) => {
    element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    document
      .querySelector<HTMLButtonElement>('[data-craft-name="aiSendToIa"]')
      ?.click();
  };
  rightClick(host.querySelector('.order-card')!);

  return {
    host,
    rightClick,
    async type(instruction: string) {
      const field = document.querySelector<HTMLTextAreaElement>(
        '#craft-ai-chat-instruction',
      )!;
      field.value = instruction;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    },
    click(name: string) {
      document
        .querySelector<HTMLElement>(`[data-craft-name="${name}"]`)!
        .click();
    },
    async copy(): Promise<string> {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });
      this.click('aiCopyPrompt');
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
      return writeText.mock.calls[0]?.[0] as string;
    },
    destroy() {
      mounted.destroy();
      host.remove();
      parent.destroy();
    },
  };
}

describe('what the AI tools send of the selected element', () => {
  beforeEach(() => document.body.replaceChildren());
  afterEach(() => document.body.replaceChildren());

  it('masks private texts and keeps what locates the element', async () => {
    const chat = selectOrderCard();
    await chat.type('Fix it');
    chat.click('aiIncludePageDomStyles');
    const prompt = await chat.copy();

    for (const secret of PRIVATE_TEXTS) expect(prompt).not.toContain(secret);
    for (const kept of KEPT_TEXTS) expect(prompt).toContain(kept);
    expect(prompt).toContain('[REDACTED]');
    expect(prompt).toContain('withheld');
    // The page keeps its own content: only the copy is masked.
    expect(chat.host.textContent).toContain('Marie Dupont');
    chat.destroy();
  });

  it('sends the text when the application asks for it, never under a sensitive mark', async () => {
    const chat = selectOrderCard({ captureTextContent: true });
    await chat.type('Fix it');
    const prompt = await chat.copy();

    expect(prompt).toContain('Marie Dupont, 12 rue des Lilas');
    expect(prompt).not.toContain('Sensitive heading');
    expect(prompt).not.toContain('Sensitive action');
    expect(prompt).not.toContain('jane.doe@example.com');
    chat.destroy();
  });

  it('copies exactly the preview shown to the person', async () => {
    const chat = selectOrderCard();
    await chat.type('Fix it');
    chat.click('aiPreview');
    const preview = () =>
      document.querySelector<HTMLElement>('[data-ai-preview]')!;
    await vi.waitFor(() =>
      expect(preview().textContent).toContain('# Instruction'),
    );
    const shown = preview().textContent;

    expect(await chat.copy()).toBe(shown);
    chat.destroy();
  });

  it('keeps two elements apart when masking makes their markup identical', async () => {
    const chat = selectOrderCard();
    const [first, second] = chat.host.querySelectorAll('.twin');
    chat.rightClick(first!);
    chat.rightClick(second!);
    chat.rightClick(second!);
    await chat.type('Fix it');

    expect(await chat.copy()).toContain('# Selected elements (3)');
    chat.destroy();
  });

  it('masks the DOM capture before anything reads it', () => {
    document.body.innerHTML =
      '<div><p>Marie Dupont</p><button>Pay</button><!--Marie Dupont--></div>';

    const capture = JSON.stringify(captureAiDomStyles(document.body));

    expect(capture).not.toContain('Marie Dupont');
    expect(capture).toContain('Pay');
  });

  it('masks the recorded events that leave with the report', () => {
    const payload = buildSendContextWebhookPayload(
      {
        instruction: 'Fix it',
        targets: [],
        events: [
          {
            id: 'event-1',
            sequence: 1,
            timestamp: 0,
            kind: 'dom',
            phase: 'emitted',
            name: 'openOrder',
            payload: {
              action: 'click',
              key: 'M',
              value: 'typed-iban-FR76',
              href: 'https://shop.test/orders?ref=query-value-42',
              target: { name: 'Marie Dupont' },
            },
            targets: [{ tagName: 'div', selector: '#orders' }],
          },
          {
            id: 'event-2',
            sequence: 2,
            timestamp: 0,
            kind: 'http',
            phase: 'succeeded',
            response: { customer: 'Marie Dupont', total: 12, status: 'paid' },
          },
        ],
      },
      DEFAULT_SEND_CONTEXT_PROMPT_OPTIONS,
    );
    const sent = JSON.stringify(payload);

    for (const secret of [
      'Marie Dupont',
      'typed-iban-FR76',
      'query-value-42',
      '"key":"M"',
    ])
      expect(sent).not.toContain(secret);
    expect(payload.events[0]?.name).toBe('openOrder');
    expect(sent).toContain('#orders');
    expect(sent).toContain('"total":12');
    expect(sent).toContain('"status":"paid"');
  });

  it('masks the texts of the app snapshot', () => {
    const buffer = createSendContextToAiBuffer({
      snapshot: () => [
        {
          source: 'state:customer',
          from: ['component:OrdersPage#1'],
          state: { name: 'Marie Dupont', count: 2, status: 'resolved' },
        },
      ],
    } as never);

    expect(buffer.snapshot()).toEqual([
      {
        source: 'state:customer',
        from: ['component:OrdersPage#1'],
        state: { name: '[REDACTED]', count: 2, status: 'resolved' },
      },
    ]);
  });
});
