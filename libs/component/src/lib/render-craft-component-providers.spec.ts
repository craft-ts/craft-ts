// @vitest-environment jsdom
// A component test provides what the component does not provide itself, like
// an application or a route. A missing service is a compile error naming it,
// not a mount failure at runtime.
import { withProviders, craftExpose, craftService } from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftComponent, p } from '../index';
import {
  renderCraftComponent,
  type CraftComponentMissingProviders,
} from './testing';

const { Counter, provideCounter } = craftService(
  { name: 'Counter', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('count', 1);
  },
);
const { Audit, provideAudit } = craftService(
  { name: 'Audit', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('log', 'audit');
  },
);

const Panel = craftComponent('RenderProvidersPanel', function* () {
  const counter = yield* Counter();
  const audit = yield* Audit();
  return p(`${counter.count}:${audit.log}`);
});

const PanelWithCounter = Panel.pipe(withProviders(() => [provideCounter()]));

describe('renderCraftComponent and the services a component needs', () => {
  it('names the services the test still has to provide', () => {
    expectTypeOf<
      CraftComponentMissingProviders<typeof Panel, []>
    >().toEqualTypeOf<'Counter' | 'Audit'>();
    expectTypeOf<
      CraftComponentMissingProviders<
        typeof Panel,
        [ReturnType<typeof provideCounter>]
      >
    >().toEqualTypeOf<'Audit'>();
    expectTypeOf<
      CraftComponentMissingProviders<typeof PanelWithCounter, []>
    >().toEqualTypeOf<'Audit'>();
  });

  it('renders once every service is provided', async () => {
    const rendered = await renderCraftComponent(Panel, {
      providers: [provideCounter(), provideAudit()],
    });
    expect(rendered.nativeElement.textContent).toBe('1:audit');
    rendered.destroy();
  });

  it('takes the services the component provides itself into account', async () => {
    const rendered = await renderCraftComponent(PanelWithCounter, {
      providers: [provideAudit()],
    });
    expect(rendered.nativeElement.textContent).toBe('1:audit');
    rendered.destroy();
  });

  it('refuses a test that leaves a service unprovided', async () => {
    await expect(
      // @ts-expect-error - Audit is not provided: the options name it.
      renderCraftComponent(Panel, { providers: [provideCounter()] }),
    ).rejects.toThrow();
    await expect(
      // @ts-expect-error - no options at all: Counter and Audit are missing.
      renderCraftComponent(Panel),
    ).rejects.toThrow();
  });
});
