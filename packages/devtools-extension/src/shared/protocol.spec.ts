import { describe, expect, it } from 'vitest';
import { createFakeWindow, settle } from '../testing/fakes';
import {
  EXTENSION_SOURCE,
  PAGE_SOURCE,
  isFromOwnWindow,
  ownOrigin,
  postFromPage,
  readExtensionCommand,
  readPageMessage,
} from './protocol';

const primitive = {
  id: 'service:Cart#1 / state:count#1',
  kind: 'state',
  name: 'count',
  hostTags: ['service:Cart#1'],
  value: 1,
};

describe('the page ↔ extension protocol', () => {
  it('reads a page message only with the page tag and a valid shape', () => {
    expect(
      readPageMessage({
        source: PAGE_SOURCE,
        type: 'hello',
        detected: true,
        url: 'http://a/',
      }),
    ).toEqual({ type: 'hello', detected: true, url: 'http://a/' });
    expect(
      readPageMessage({
        source: PAGE_SOURCE,
        type: 'snapshot',
        at: 1,
        primitives: [primitive],
      }),
    ).toMatchObject({ type: 'snapshot', primitives: [primitive] });

    // Untagged, tagged by the extension, or tagged by someone else.
    expect(
      readPageMessage({ type: 'hello', detected: true, url: 'x' }),
    ).toBeUndefined();
    expect(
      readPageMessage({
        source: EXTENSION_SOURCE,
        type: 'hello',
        detected: true,
        url: 'x',
      }),
    ).toBeUndefined();
    expect(
      readPageMessage({
        source: 'react-devtools',
        type: 'hello',
        detected: true,
        url: 'x',
      }),
    ).toBeUndefined();
    // Tagged, but not shaped like what the agent posts.
    expect(
      readPageMessage({ source: PAGE_SOURCE, type: 'hello' }),
    ).toBeUndefined();
    expect(
      readPageMessage({
        source: PAGE_SOURCE,
        type: 'snapshot',
        at: 1,
        primitives: [{ ...primitive, kind: 'virus' }],
      }),
    ).toBeUndefined();
    expect(
      readPageMessage({ source: PAGE_SOURCE, type: 'eval', code: '1' }),
    ).toBeUndefined();
    expect(readPageMessage('craft-ts-devtools-page')).toBeUndefined();
    expect(readPageMessage(null)).toBeUndefined();
  });

  it('reads only the three commands an extension sends', () => {
    expect(
      readExtensionCommand({ source: EXTENSION_SOURCE, type: 'connect' }),
    ).toEqual({
      type: 'connect',
    });
    expect(
      readExtensionCommand({ source: EXTENSION_SOURCE, type: 'write' }),
    ).toBeUndefined();
    expect(
      readExtensionCommand({ source: PAGE_SOURCE, type: 'connect' }),
    ).toBeUndefined();
    expect(readExtensionCommand({ type: 'connect' })).toBeUndefined();
  });

  it('accepts only events whose source is the window itself', () => {
    const own = createFakeWindow();
    const iframe = createFakeWindow('http://localhost:4200/frame');
    const event = (source: unknown) => ({ source }) as MessageEvent;
    expect(isFromOwnWindow(event(own), own)).toBe(true);
    expect(isFromOwnWindow(event(iframe), own)).toBe(false);
    expect(isFromOwnWindow(event(null), own)).toBe(false);
  });

  it('posts to its own origin, never to any origin', async () => {
    const own = createFakeWindow('https://shop.example/cart');
    expect(ownOrigin(own)).toBe('https://shop.example');
    postFromPage(own, {
      type: 'hello',
      detected: false,
      url: own.location.href,
    });
    await settle();
    expect(own.posted).toEqual([
      {
        source: PAGE_SOURCE,
        type: 'hello',
        detected: false,
        url: 'https://shop.example/cart',
      },
    ]);
  });
});
