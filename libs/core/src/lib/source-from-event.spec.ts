// @vitest-environment jsdom
import { CraftTestBed } from './host/craft-test-bed';
import { beforeEach, describe, expect, it } from 'vitest';
import { sourceFromEvent, SourceFromEvent } from './source-from-event';

describe('sourceFromEvent', () => {
  let button: HTMLButtonElement;

  beforeEach(() => {
    button = document.createElement('button');
    document.body.appendChild(button);
  });

  it('should create a signal source that updates on event', () => {
    let eventSource!: SourceFromEvent<MouseEvent>;
    CraftTestBed.runInCraftContext(() => {
      eventSource = sourceFromEvent<MouseEvent>(button, 'click');
    });
    expect(eventSource()).toBe(undefined);

    const clickEvent = new MouseEvent('click');
    button.dispatchEvent(clickEvent);
    expect(eventSource()).toBe(clickEvent);
  });

  it('should remove listener when disposed manually', () => {
    let eventSource!: SourceFromEvent<MouseEvent>;
    CraftTestBed.runInCraftContext(() => {
      eventSource = sourceFromEvent<MouseEvent>(button, 'click');
    });

    // Verify initial state
    expect(eventSource()).toBe(undefined);

    // Fire an event to confirm listener is active
    const clickEvent = new MouseEvent('click');
    button.dispatchEvent(clickEvent);
    expect(eventSource()).toBe(clickEvent);

    // Dispose manually
    eventSource.dispose();

    // Fire another event - it should not update the signal
    const clickEvent2 = new MouseEvent('click');
    button.dispatchEvent(clickEvent2);
    expect(eventSource()).toBe(clickEvent); // Should still be the first event
  });

  it('should call dispose when DestroyRef triggers onDestroy', () => {
    let eventSource!: SourceFromEvent<MouseEvent>;
    CraftTestBed.runInCraftContext(() => {
      eventSource = sourceFromEvent<MouseEvent>(button, 'click');
    });

    // Verify initial state and listener works
    expect(eventSource()).toBe(undefined);
    const clickEvent = new MouseEvent('click');
    button.dispatchEvent(clickEvent);
    expect(eventSource()).toBe(clickEvent);

    // Destroy the pure Craft test injector (this triggers DestroyRef.onDestroy).
    CraftTestBed.resetTestingModule();

    // Fire another event - it should not update the signal after component destruction
    const clickEvent2 = new MouseEvent('click');
    button.dispatchEvent(clickEvent2);
    expect(eventSource()).toBe(clickEvent); // Should still be the first event
  });

  it('should create a signal source that updates on event and use computed value', () => {
    let eventSource!: SourceFromEvent<{
      offsetX: number;
      offsetY: number;
    }>;
    CraftTestBed.runInCraftContext(() => {
      eventSource = sourceFromEvent(button, 'click', {
        computedValue: (event: MouseEvent) => ({
          offsetX: event.offsetX,
          offsetY: event.offsetY,
        }),
      });
    });
    expect(eventSource()).toBe(undefined);

    const clickEvent = new MouseEvent('click');
    button.dispatchEvent(clickEvent);
    expect(eventSource()).toEqual({
      offsetX: clickEvent.offsetX,
      offsetY: clickEvent.offsetY,
    });
  });
});
