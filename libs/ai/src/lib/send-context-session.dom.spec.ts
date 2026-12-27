// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  withProviders,
  craftMethod,
  craftService,
  injectCorrelationIdService,
  provideCorrelationIdTracking,
} from '@craft-ts/core';
import {
  button,
  craftComponent,
  renderCraftComponent,
} from '@craft-ts/component';
import {
  provideSendContextSession,
  SendContextSession as SendContextSessionService,
  type SendContextSession,
} from './send-context-session';

const renderCraftComponentForSpec = renderCraftComponent as unknown as (
  component: unknown,
  options?: { providers?: readonly unknown[] },
) => Promise<{
  nativeElement: HTMLElement;
  flush: () => Promise<void>;
  destroy: () => void;
}>;

describe('send context session DOM capture', () => {
  it('passes each native click correlation id through to its Craft method', async () => {
    let session!: SendContextSession;
    const methodCorrelationIds: (string | null)[] = [];
    const { CorrelatedClickView, provideCorrelatedClickView } = craftService(
      { name: 'correlatedClickView', providedIn: 'toProvide' },
      function* () {
        yield* craftMethod('save', function* () {
          methodCorrelationIds.push(
            injectCorrelationIdService()?.lastCorrelationId() ?? null,
          );
        });
      },
    );
    const component = craftComponent('correlatedClick', function* () {
      session = yield* SendContextSessionService();
      const { save } = yield* CorrelatedClickView();
      return button({ click: save }, 'Save');
    }).pipe(
      withProviders(() => [
        provideCorrelatedClickView(),
        ...provideSendContextSession(),
      ]),
    );
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponentForSpec(component, {
      providers: [provideCorrelationIdTracking()] as never,
    });
    session.startRecord('correlated DOM clicks');

    const target = element.querySelector('button')!;
    target.click();
    await flush();
    target.click();
    await flush();

    const clicks = session.events.filter(
      (event) =>
        event.kind === 'dom' &&
        event.payload !== undefined &&
        event.payload !== null &&
        Object.hasOwn(event.payload, 'action') &&
        Reflect.get(event.payload, 'action') === 'click',
    );
    expect(clicks).toHaveLength(2);
    expect(clicks.map((event) => event.correlationId)).toEqual(
      methodCorrelationIds,
    );
    expect(clicks[0]?.correlationId).toEqual(expect.any(String));
    expect(clicks[1]?.correlationId).toEqual(expect.any(String));
    expect(clicks[0]?.correlationId).not.toBe(clicks[1]?.correlationId);

    destroy();
  });

  it('records no accessible name under data-craft-sensitive', async () => {
    let session!: SendContextSession;
    const component = craftComponent('sensitiveClick', function* () {
      session = yield* SendContextSessionService();
      return button(
        { type: 'button', click: () => undefined },
        'Cancel treatment',
      );
    }).pipe(withProviders(() => [...provideSendContextSession()]));
    const { nativeElement, flush, destroy } = await renderCraftComponentForSpec(
      component,
      {
        providers: [provideCorrelationIdTracking()] as never,
      },
    );
    // The renderer keeps `data-craft-*` for itself: the mark is set on the DOM.
    const target = nativeElement.querySelector('button')!;
    target.setAttribute('data-craft-sensitive', '');
    session.startRecord('sensitive click');

    target.click();
    await flush();

    const clicks = session.events.filter((event) => event.kind === 'dom');
    expect(clicks.length).toBeGreaterThan(0);
    expect(JSON.stringify(clicks)).not.toContain('Cancel treatment');

    destroy();
  });
});
