import {
  CraftRouterOutlet,
  loadCraftComponent,
  craftComponent,
  p,
  renderCraftComponent,
} from '@craft-ts/component';
import {
  provideCraftRouter,
  runInCraftContext,
  withHashLocation,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';

/** Page minimale qui affiche son nom. */
const pages = new Map<string, ReturnType<typeof craftComponent>>();
export const page = (name: string) => {
  let component = pages.get(name);
  if (!component) {
    component = craftComponent(name, () =>
      p({ 'data-page': name }, name),
    ) as never;
    pages.set(name, component);
  }
  return component;
};

/** Laisse la chaîne guard/resolve/chargement asynchrone se terminer. */
export async function settleRouter(flush: () => Promise<void>) {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await flush();
  }
}

/** Monte un routeur + outlet dans jsdom et rend la main sur la navigation. */
export async function mountRouter(
  routes: unknown[],
  url = '/',
  options: { providers?: unknown[]; hash?: boolean; features?: unknown[] } = {},
) {
  window.history.replaceState(null, '', url);
  const features = [
    ...(options.hash ? [withHashLocation()] : []),
    ...(options.features ?? []),
  ];
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      ...(provideCraftRouter as (...args: unknown[]) => unknown[])(
        routes,
        ...features,
      ),
      ...(options.providers ?? []),
    ] as never,
  });
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const go = async (to: string) => {
    // Pas attendue : la réponse vient avec la page, que des tests retiennent.
    void router.navigateByUrl(to);
    await settleRouter(rendered.flush);
  };
  const text = () => rendered.element.textContent ?? '';
  return {
    rendered,
    router,
    go,
    text,
    location: () => window.location.pathname + window.location.search,
  };
}

/** Cible de route paresseuse, comme `craftRoute` l'attend. */
export const lazy = (name: string) =>
  loadCraftComponent(async () => page(name) as never);
