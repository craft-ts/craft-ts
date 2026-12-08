import type { CraftDevToolsPrimitiveKind } from '@craft-ts/core/devtools';
import type { DevToolsValue } from './serialize';

/**
 * The messages between the inspected page, the content script, the service
 * worker and the panel.
 *
 * Page ↔ content script travel over `window.postMessage` and carry an explicit
 * `source` tag; each side only reads a message posted by its own window with
 * the other side's tag. Content script ↔ service worker ↔ panel travel over
 * `chrome.runtime` ports and need no tag: only this extension can open them.
 */
export const PAGE_SOURCE = 'craft-ts-devtools-page';
export const EXTENSION_SOURCE = 'craft-ts-devtools-extension';

/** The page key the agent reads; `CRAFT_DEVTOOLS_HOOK_KEY` in the core. */
export const HOOK_KEY = '__CRAFT_DEVTOOLS__';

export const CONTENT_PORT = 'craft-ts-devtools:content';
export const PANEL_PORT = 'craft-ts-devtools:panel';

/** One primitive, as it leaves the page: plain data only. */
export type SerializedPrimitive = Readonly<{
  id: string;
  kind: CraftDevToolsPrimitiveKind;
  name: string;
  hostTags: readonly string[];
  value?: DevToolsValue;
  status?: string;
  error?: DevToolsValue;
  readError?: string;
}>;

export type TimelineEventType =
  | 'registered'
  | 'released'
  | 'changed'
  | 'status';

export type TimelineEvent = Readonly<{
  seq: number;
  /** `Date.now()` in the page. */
  at: number;
  type: TimelineEventType;
  id: string;
  kind: CraftDevToolsPrimitiveKind;
  name: string;
  status?: string;
  previousStatus?: string;
  /** One line describing the value after the event. */
  preview?: string;
}>;

/** What the page agent posts. */
export type PageMessage =
  | Readonly<{ type: 'hello'; detected: boolean; url: string }>
  | Readonly<{
      type: 'snapshot';
      at: number;
      primitives: readonly SerializedPrimitive[];
    }>
  | Readonly<{ type: 'events'; events: readonly TimelineEvent[] }>;

/** What the extension asks the page agent. */
export type ExtensionCommand = Readonly<{
  type: 'ping' | 'connect' | 'disconnect';
}>;

/** What the panel sends to the service worker. */
export type PanelMessage =
  | Readonly<{ type: 'panel/init'; tabId: number }>
  | ExtensionCommand;

/** What the service worker sends to the panel. */
export type PanelInbound =
  | PageMessage
  | Readonly<{ type: 'content/disconnected' }>;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const KINDS: ReadonlySet<string> = new Set<CraftDevToolsPrimitiveKind>([
  'state',
  'query',
  'mutation',
  'asyncProcess',
  'queryParams',
  'computed',
  'method',
  'effect',
]);

const isPrimitive = (value: unknown): value is SerializedPrimitive =>
  isRecord(value) &&
  typeof value['id'] === 'string' &&
  typeof value['name'] === 'string' &&
  typeof value['kind'] === 'string' &&
  KINDS.has(value['kind']) &&
  Array.isArray(value['hostTags']) &&
  value['hostTags'].every((tag) => typeof tag === 'string');

const isEvent = (value: unknown): value is TimelineEvent =>
  isRecord(value) &&
  typeof value['seq'] === 'number' &&
  typeof value['at'] === 'number' &&
  typeof value['type'] === 'string' &&
  typeof value['id'] === 'string' &&
  typeof value['name'] === 'string' &&
  typeof value['kind'] === 'string' &&
  KINDS.has(value['kind']);

/** The payload of a page message, or `undefined` for anything else. */
export function readPageMessage(data: unknown): PageMessage | undefined {
  if (!isRecord(data) || data['source'] !== PAGE_SOURCE) return undefined;
  switch (data['type']) {
    case 'hello':
      return typeof data['detected'] === 'boolean' &&
        typeof data['url'] === 'string'
        ? { type: 'hello', detected: data['detected'], url: data['url'] }
        : undefined;
    case 'snapshot':
      return typeof data['at'] === 'number' &&
        Array.isArray(data['primitives']) &&
        data['primitives'].every(isPrimitive)
        ? { type: 'snapshot', at: data['at'], primitives: data['primitives'] }
        : undefined;
    case 'events':
      return Array.isArray(data['events']) && data['events'].every(isEvent)
        ? { type: 'events', events: data['events'] }
        : undefined;
    default:
      return undefined;
  }
}

/** The command an extension message carries, or `undefined`. */
export function readExtensionCommand(
  data: unknown,
): ExtensionCommand | undefined {
  if (!isRecord(data) || data['source'] !== EXTENSION_SOURCE) return undefined;
  const type = data['type'];
  return type === 'ping' || type === 'connect' || type === 'disconnect'
    ? { type }
    : undefined;
}

/**
 * Whether a `message` event comes from the window itself — not from an
 * iframe, an opener or another extension's frame posting into this one.
 */
export function isFromOwnWindow(event: MessageEvent, own: Window): boolean {
  return event.source === own;
}

/**
 * The target origin for a message to our own window: its origin, or `*` for
 * an opaque one (`file:`, sandboxed), which no other origin can match anyway.
 */
export function ownOrigin(own: Window): string {
  const origin = own.location.origin;
  return origin && origin !== 'null' ? origin : '*';
}

export function postToPage(own: Window, command: ExtensionCommand): void {
  own.postMessage({ source: EXTENSION_SOURCE, ...command }, ownOrigin(own));
}

export function postFromPage(own: Window, message: PageMessage): void {
  own.postMessage({ source: PAGE_SOURCE, ...message }, ownOrigin(own));
}
