// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { runInCraftContext, provideCraftRouter } from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { demoRoutes } from './app.routes';

describe('App navbar', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
  });

  it('reopens the examples panel after several navigations', async () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(demoRoutes.toRoutes())],
    });

    const element = document.createElement('div');
    document.body.append(element);
    const mounted = mountCraftComponent(
      App,
      element,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();

    const toggle = () => {
      element
        .querySelector<HTMLButtonElement>('[data-testid="nav-toggle"]')
        ?.click();
      CraftTestBed.tick();
    };
    const clickNavLink = async (label: string) => {
      const link = await vi.waitFor(() => {
        const match = Array.from(
          element.querySelectorAll<HTMLAnchorElement>('a'),
        ).find((anchor) => anchor.textContent?.trim() === label);
        expect(match).toBeDefined();
        return match;
      });
      link!.click();
      CraftTestBed.tick();
    };

    const destinations = [
      'Reactive Composition',
      'Content Projection',
      'CSS Variables — Overview',
      'Pixel Art',
    ];

    for (const label of destinations) {
      toggle();
      await vi.waitFor(() =>
        expect(
          element.querySelector('[data-testid="nav-panel"]'),
        ).not.toBeNull(),
      );

      await clickNavLink(label);
      await vi.waitFor(() =>
        expect(element.querySelector('[data-testid="nav-panel"]')).toBeNull(),
      );
    }

    toggle();
    await vi.waitFor(() =>
      expect(element.querySelector('[data-testid="nav-panel"]')).not.toBeNull(),
    );

    mounted.destroy();
  });

  it('intercepts an example link before closing the navigation panel', () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(demoRoutes.toRoutes())],
    });

    const router = runInCraftContext(CraftTestBed.inject(CraftInjector), () =>
      ɵinjectCraftRouterRuntime(),
    );
    if (router === null) throw new Error('Craft router was not provided');
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl');
    const element = document.createElement('div');
    document.body.append(element);
    const mounted = mountCraftComponent(
      App,
      element,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();

    element
      .querySelector<HTMLButtonElement>('[data-testid="nav-toggle"]')
      ?.click();
    CraftTestBed.tick();
    const link = Array.from(
      element.querySelectorAll<HTMLAnchorElement>('a'),
    ).find((anchor) => anchor.textContent?.trim() === 'Reactive Composition');

    expect(link).toBeDefined();
    if (link === undefined) {
      throw new Error('Reactive Composition link was not rendered');
    }
    link.click();

    expect(navigateByUrl).toHaveBeenCalledTimes(1);
    mounted.destroy();
  });

  it('opens the panel from the keyboard, focuses its first link and closes on Escape', async () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(demoRoutes.toRoutes())],
    });

    const element = document.createElement('div');
    document.body.append(element);
    const mounted = mountCraftComponent(
      App,
      element,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();

    element
      .querySelector<HTMLButtonElement>('[data-testid="nav-toggle"]')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );
    CraftTestBed.tick();

    await vi.waitFor(() => {
      const first = element.querySelector<HTMLAnchorElement>(
        '[data-testid="nav-panel"] [data-testid="nav-link"]',
      );
      expect(first).not.toBeNull();
      expect(document.activeElement).toBe(first);
    });

    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    CraftTestBed.tick();
    await vi.waitFor(() =>
      expect(element.querySelector('[data-testid="nav-panel"]')).toBeNull(),
    );

    mounted.destroy();
  });

  it('lists Craft Lazy Layout when the parent lazy-layout route is enabled', async () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(demoRoutes.toRoutes())],
    });

    const element = document.createElement('div');
    document.body.append(element);
    const mounted = mountCraftComponent(
      App,
      element,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();

    element
      .querySelector<HTMLButtonElement>('[data-testid="nav-toggle"]')
      ?.click();
    CraftTestBed.tick();

    const labels = Array.from(element.querySelectorAll('a')).map((anchor) =>
      anchor.textContent?.trim(),
    );
    expect(labels).toContain('Craft Lazy Layout');

    mounted.destroy();
  });
});
