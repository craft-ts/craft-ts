import type {
  SendContextEvent,
  SendContextPayload,
  SendContextTarget,
} from './send-context-session';
import { aiPerformanceSection } from './ai-performance';
import { maskEventsForAi, withMaskingNotice } from './send-context-mask';

/** What the chat puts in the clipboard when the user copies a prompt. */
export interface SendContextPromptOptions {
  readonly includeTargets: boolean;
  readonly includeComponent: boolean;
  readonly includeTimeline: boolean;
  readonly includeTimelineJson: boolean;
  readonly includeAppSnapshot: boolean;
  readonly includeDomStyles: boolean;
  readonly includePageDomStyles: boolean;
  /** Long tasks and send-context timings; on unless explicitly `false`. */
  readonly includePerformance?: boolean;
}

export const DEFAULT_SEND_CONTEXT_PROMPT_OPTIONS: SendContextPromptOptions = {
  includeTargets: true,
  includeComponent: true,
  includeTimeline: true,
  includeTimelineJson: false,
  includeAppSnapshot: true,
  includeDomStyles: false,
  includePageDomStyles: false,
  includePerformance: true,
};

/** A short, human-readable name for a captured element. */
export function describeTarget(target: SendContextTarget): string {
  if (target.selector) return target.selector;
  const text = (target.textContent ?? '').trim();
  return text
    ? `<${target.tagName}> ${text.slice(0, 40)}`
    : `<${target.tagName}>`;
}

/** `12:04:07.412 · http succeeded · getUser` — the timeline row and export line. */
export function formatEventLine(event: SendContextEvent): string {
  const time = new Date(event.timestamp).toISOString().slice(11, 23);
  const name = event.name ? ` · ${event.name}` : '';
  return `${time} · ${event.kind} ${event.phase}${name}`;
}

/** `JSON.stringify` that degrades to a marker instead of throwing. */
export function safeJson(value: unknown, fallback: string): string {
  try {
    return JSON.stringify(value, null, 2) ?? fallback;
  } catch {
    return fallback;
  }
}

/** One kind of browser stall the recorder measured: how many, and the worst. */
export interface SendContextStallSummary {
  readonly count: number;
  readonly worstMs: number;
}

/**
 * What the recorder measured of the page's responsiveness (`browser.longtask`,
 * `browser.slow-event`), counted once at send time. The events themselves
 * stay in the archive; a timeline of them would be the page redrawing itself
 * over the stalls it is meant to show.
 */
export interface SendContextPerformanceSummary {
  readonly longTasks: SendContextStallSummary;
  readonly slowEvents: SendContextStallSummary;
  /** The first and the last stall, as `HH:MM:SS.mmm`. */
  readonly from: string;
  readonly to: string;
}

const stallOf = (
  events: readonly SendContextEvent[],
  name: string,
): SendContextStallSummary => {
  const named = events.filter((event) => event.name === name);
  const durations = named.map((event) => {
    const duration = (event.payload as { durationMs?: unknown } | undefined)
      ?.durationMs;
    return typeof duration === 'number' ? duration : 0;
  });
  return {
    count: named.length,
    worstMs: Math.round(Math.max(0, ...durations)),
  };
};

/** The stalls among `events`, or `undefined` when the page had none. */
export function summarizePerformance(
  events: readonly SendContextEvent[],
): SendContextPerformanceSummary | undefined {
  const longTasks = stallOf(events, 'browser.longtask');
  const slowEvents = stallOf(events, 'browser.slow-event');
  if (longTasks.count + slowEvents.count === 0) return undefined;
  const stalls = events.filter(
    (event) =>
      event.name === 'browser.longtask' || event.name === 'browser.slow-event',
  );
  const clock = (event: SendContextEvent | undefined) =>
    new Date(event?.timestamp ?? 0).toISOString().slice(11, 23);
  return {
    longTasks,
    slowEvents,
    from: clock(stalls[0]),
    to: clock(stalls.at(-1)),
  };
}

export interface SendContextPromptInput {
  readonly instruction: string;
  readonly targets: readonly SendContextTarget[];
  readonly events: readonly SendContextEvent[];
  readonly payload?: SendContextPayload;
  readonly timelineJson?: string;
  readonly performance?: SendContextPerformanceSummary;
  readonly captures?: {
    readonly component?: unknown;
    readonly page?: unknown;
  };
  /** Keep the texts of the recorded events; they are masked by default. */
  readonly captureTextContent?: boolean;
}

/**
 * Versioned body sent to a configured context webhook. The structured fields
 * are the source data used to render `prompt`, so an agent can either consume
 * the markdown directly or rebuild a richer experience from the context.
 */
export interface SendContextWebhookPayload {
  readonly version: 1;
  readonly prompt: string;
  readonly instruction: string;
  readonly selectedElements: readonly SendContextTarget[];
  readonly events: readonly SendContextEvent[];
  readonly snapshot: SendContextPayload['snapshot'];
  readonly performance?: SendContextPerformanceSummary;
  readonly captures: {
    readonly component?: unknown;
    readonly page?: unknown;
  };
  readonly component?: Omit<SendContextPayload, 'snapshot' | 'targets'>;
}

/** Builds the exact payload shared by webhook sending and the copy fallback. */
export function buildSendContextWebhookPayload(
  input: SendContextPromptInput,
  options: SendContextPromptOptions,
): SendContextWebhookPayload {
  const events = maskEventsForAi(input.events, {
    captureTextContent: input.captureTextContent,
  });
  const prompt = buildSendContextPrompt({ ...input, events }, options);
  const payload = input.payload;
  const component = payload
    ? (() => {
        const { snapshot: _snapshot, targets: _targets, ...rest } = payload;
        return rest;
      })()
    : undefined;

  return {
    version: 1,
    prompt,
    instruction: input.instruction,
    selectedElements: input.targets,
    events,
    ...(input.performance ? { performance: input.performance } : {}),
    snapshot: payload?.snapshot ?? [],
    captures: input.captures ?? {},
    ...(component ? { component } : {}),
  };
}

/**
 * Renders the markdown prompt the user pastes into their AI assistant. Every
 * section is opt-in so a prompt stays small enough to be useful.
 */
export function buildSendContextPrompt(
  input: SendContextPromptInput,
  options: SendContextPromptOptions,
): string {
  const sections: string[] = ['# Instruction', input.instruction.trim(), ''];
  const payload = input.payload;
  const captures = input.captures ?? {};

  if (options.includeTargets && input.targets.length > 0) {
    sections.push(`# Selected elements (${input.targets.length})`);
    for (const target of input.targets) {
      sections.push(`## ${describeTarget(target)}`);
      const text = (target.textContent ?? '').trim();
      if (text) sections.push(`- textContent: ${JSON.stringify(text)}`);
      if (target.outerHTML) {
        sections.push('```html', target.outerHTML, '```');
      }
    }
    sections.push('');
  }

  if (options.includeComponent && payload) {
    sections.push(
      '# Component information',
      `- hostName: ${payload.hostName}`,
      `- tagList: ${safeJson(payload.tagList, '[]')}`,
      `- coords: (${payload.coords.x}, ${payload.coords.y})`,
      '',
      '# Component host outerHTML (truncated)',
      '```html',
      payload.outerHTML,
      '```',
      '',
    );
  }

  if (options.includeTimeline && input.events.length > 0) {
    sections.push(
      `# Timeline (${input.events.length} events)`,
      '```',
      input.events.map(formatEventLine).join('\n'),
      '```',
      '',
    );
  }

  if (options.includeTimeline && input.performance) {
    const { longTasks, slowEvents, from, to } = input.performance;
    sections.push(
      '# Page stalls measured while recording',
      `- browser.longtask: ${longTasks.count} (worst ${longTasks.worstMs} ms)`,
      `- browser.slow-event: ${slowEvents.count} (worst ${slowEvents.worstMs} ms)`,
      `- between ${from} and ${to}`,
      '',
    );
  }

  if (options.includeTimelineJson && input.timelineJson) {
    sections.push(
      '# Timeline (JSON)',
      '```json',
      input.timelineJson,
      '```',
      '',
    );
  }

  if (options.includeDomStyles && captures.component !== undefined) {
    sections.push(
      '# Component DOM + computed CSS styles',
      '```json',
      safeJson(captures.component, '[unserializable capture]'),
      '```',
      '',
    );
  }

  if (options.includePageDomStyles && captures.page !== undefined) {
    sections.push(
      '# Full page DOM + computed CSS styles',
      '```json',
      safeJson(captures.page, '[unserializable capture]'),
      '```',
      '',
    );
  }

  if (options.includeAppSnapshot && payload && payload.snapshot.length > 0) {
    sections.push(
      `# App snapshot (${payload.snapshot.length} reports)`,
      '```json',
      safeJson(payload.snapshot, '[unserializable snapshot]'),
      '```',
      '',
    );
  }

  const prompt = withMaskingNotice(sections.join('\n').trimEnd());
  return options.includePerformance === false
    ? prompt
    : prompt + aiPerformanceSection();
}
