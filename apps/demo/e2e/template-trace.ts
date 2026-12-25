import type { ConsoleMessage, Page } from '@playwright/test';

export type TemplateTraceEvent = {
  readonly phase?: string;
  readonly componentName?: string;
  readonly kind?: string;
  readonly name?: string;
  readonly renderCount?: number;
};

/**
 * What an action makes Craft render:
 *
 * - `in-place`: only the bindings that read the changed value are written;
 * - `new-part`: a component or a block appears, and nothing runs again;
 * - a list: the components whose body, or a block of theirs, runs again.
 *   Anything missing from the list, the app shell first, must stay as it is.
 */
export type TemplateTraceOutcome = 'in-place' | 'new-part' | readonly string[];

export type TemplateTraceCapture = {
  /** The events logged so far, once their console arguments are read. */
  readonly settled: () => Promise<readonly TemplateTraceEvent[]>;
};

/** Captures the development-only Craft template trace emitted by the demo. */
export function captureTemplateTrace(page: Page): TemplateTraceCapture {
  const events: TemplateTraceEvent[] = [];
  const reads: Promise<void>[] = [];

  page.on('console', (message) => {
    if (message.text().includes('[trace:template]')) {
      reads.push(readTraceEvents(message, events));
    }
  });

  return {
    settled: async () => {
      // Console messages arrive in order: once this one is here, so are all the
      // traces logged before it.
      const marker = `[trace:marker] ${reads.length} ${events.length}`;
      await Promise.all([
        page.waitForEvent('console', (message) => message.text() === marker),
        page.evaluate((text) => console.log(text), marker),
      ]);
      await Promise.all(reads);
      return [...events];
    },
  };
}

async function readTraceEvents(
  message: ConsoleMessage,
  events: TemplateTraceEvent[],
): Promise<void> {
  for (const argument of message.args()) {
    try {
      const value: unknown = await argument.jsonValue();
      if (isTemplateTraceEvent(value)) events.push(value);
    } catch {
      // Browser console handles can become unavailable during navigation.
    }
  }
}

/** Classifies what the events logged after an action say was rendered. */
export function templateTraceOutcome(
  events: readonly TemplateTraceEvent[],
): TemplateTraceOutcome {
  const rerun = events.filter((event) => event.phase === 'update');
  if (rerun.length > 0) {
    return [...new Set(rerun.map((event) => event.componentName ?? ''))].sort();
  }
  if (events.some((event) => event.phase === 'initialRender')) {
    return 'new-part';
  }
  return 'in-place';
}

function isTemplateTraceEvent(value: unknown): value is TemplateTraceEvent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'phase' in value &&
    typeof value.phase === 'string' &&
    'renderCount' in value &&
    typeof value.renderCount === 'number'
  );
}
