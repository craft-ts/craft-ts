// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import {
  CraftInjector,
  LocalStoragePersister,
  SessionStorageService,
  provideCraftRouter,
  provideGlobalPersisterHandlerService,
  provideLocalStoragePersister,
  provideSessionStoragePersister,
  provideStoragePersister,
  provideStorageService,
  runInCraftContext,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app';
import { demoRoutes } from '../../app.routes';

/**
 * The people page of the Routing example, reached through the real router: its
 * "recent searches" follow the URL, so a search the visitor lands on counts as
 * one even though they never pressed Search.
 */
describe('Effect UI people: the history follows the URL', () => {
  let mounted: { destroy(): void } | undefined;
  let element: HTMLElement;
  let navigate: (url: string) => Promise<void>;

  afterEach(() => {
    mounted?.destroy();
    mounted = undefined;
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
  });

  async function open(url: string) {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
    CraftTestBed.configureTestingModule({
      providers: [
        provideGlobalPersisterHandlerService(),
        provideLocalStoragePersister(),
        provideSessionStoragePersister(),
        provideStoragePersister(function* () {
          return yield* LocalStoragePersister();
        }),
        provideStorageService(function* () {
          return yield* SessionStorageService();
        }),
        provideCraftRouter(demoRoutes.toRoutes()),
      ],
    });
    const injector = CraftTestBed.inject(CraftInjector);
    element = document.createElement('div');
    document.body.append(element);
    mounted = mountCraftComponent(App, element, injector);
    CraftTestBed.tick();
    const runtime = runInCraftContext(injector, () =>
      ɵinjectCraftRouterRuntime(),
    );
    if (!runtime) throw new Error('Craft router was not provided');
    navigate = async (target) => {
      await runtime.navigateByUrl(target);
      CraftTestBed.tick();
    };
    await navigate(url);
    // The page mounts under a loaded CI machine too: the 1 s default is tight.
    await vi.waitFor(
      () =>
        expect(
          element.querySelector('[data-testid="effect-people"]'),
        ).not.toBeNull(),
      { timeout: 10_000 },
    );
  }

  const recent = () => {
    const text = element.textContent ?? '';
    const start = text.indexOf('Recent searches:');
    if (start < 0) return undefined;
    return [...element.querySelectorAll('span')]
      .filter((span) => span.className.includes('mono'))
      .map((span) => span.textContent);
  };

  it('shows no history on a page opened without a search', async () => {
    await open('/effect-ui/people');
    expect(element.textContent).not.toContain('Recent searches:');
  });

  it('counts the search a link lands on, and then each search the URL changes to', async () => {
    await open('/effect-ui/people?searchText=ada');
    await vi.waitFor(() => expect(recent()).toEqual(['ada']));

    await navigate('/effect-ui/people?searchText=grace');
    await vi.waitFor(() => expect(recent()).toEqual(['grace', 'ada']));

    await navigate('/effect-ui/people?searchText=ada');
    await vi.waitFor(() => expect(recent()).toEqual(['ada', 'grace']));
  });
});
