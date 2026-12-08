// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ɵmountGuidedResumeChat } from './guided-resume-chat';
import { handOff, parseHandoffRequest } from './guided-resume-handoff';

const REQUEST_ID = '00000000-0000-4000-8000-000000000021';
const previousFetch = globalThis.fetch;

function message(id: number, kind: string, text: string) {
  return { id, at: '2026-12-07T10:00:00.000Z', from: 'ai', kind, text };
}

function serveMessages(batches: unknown[][]) {
  globalThis.fetch = vi.fn(async () =>
    Response.json({ messages: batches.shift() ?? [] }),
  ) as typeof fetch;
}

const panel = () =>
  document.querySelector<HTMLElement>(
    '[data-craft-guided-resume-chat] section',
  )!;
const launcher = () =>
  document.querySelector<HTMLButtonElement>(
    '[data-craft-guided-resume-chat] > button',
  )!;
const isOpen = () => panel().style.display === 'flex';

describe('guided resume chat', () => {
  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = previousFetch;
    document.body.replaceChildren();
  });

  it('steps aside while the person observes the page, then comes back as it was', async () => {
    vi.useFakeTimers();
    serveMessages([
      [message(1, 'step', 'Recette démarrée.')],
      [message(2, 'handoff', 'Observe le refus de la commande.')],
    ]);
    const dispose = ɵmountGuidedResumeChat('http://127.0.0.1:4319', REQUEST_ID);
    await vi.advanceTimersByTimeAsync(0);
    expect(isOpen()).toBe(true);

    const observed = handOff(
      parseHandoffRequest({ message: 'Observe le refus de la commande.' }),
      { capture: () => ({}) },
    );
    expect(isOpen()).toBe(false);
    expect(launcher().getAttribute('aria-expanded')).toBe('false');

    // The hand-off announcement reaches the thread while the person observes:
    // it is counted, not opened over the page.
    await vi.advanceTimersByTimeAsync(1_600);
    expect(isOpen()).toBe(false);
    expect(launcher().textContent).toContain('(1)');

    document
      .querySelector<HTMLButtonElement>(
        '[data-craft-guided-resume-handoff] button',
      )!
      .click();
    await observed;
    expect(isOpen()).toBe(true);
    dispose();
  });

  it('can be reopened during the observation and stays closed after it if it was closed', async () => {
    vi.useFakeTimers();
    serveMessages([[message(1, 'step', 'Recette démarrée.')]]);
    const dispose = ɵmountGuidedResumeChat('http://127.0.0.1:4319', REQUEST_ID);
    await vi.advanceTimersByTimeAsync(0);
    launcher().click();
    expect(isOpen()).toBe(false);

    const first = handOff(parseHandoffRequest({ message: 'Observe.' }), {
      capture: () => ({}),
    });
    launcher().click();
    expect(isOpen()).toBe(true);
    document
      .querySelector<HTMLButtonElement>(
        '[data-craft-guided-resume-handoff] button',
      )!
      .click();
    await first;
    // The person chose to read the thread: ending the hand-off keeps it open.
    expect(isOpen()).toBe(true);

    launcher().click();
    const second = handOff(
      parseHandoffRequest({ message: 'Observe encore.' }),
      {
        capture: () => ({}),
      },
    );
    document
      .querySelector<HTMLButtonElement>(
        '[data-craft-guided-resume-handoff] button',
      )!
      .click();
    await second;
    expect(isOpen()).toBe(false);
    dispose();
  });
});
