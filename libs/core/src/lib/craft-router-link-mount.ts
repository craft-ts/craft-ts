import {
  ɵinjectCraftNodeEffectFactoryIn,
  type CraftNodeDirectiveContext,
} from './craft-node-directive';
import { ɵinjectCraftPlatform } from './craft-platform';
import { ɵinjectCraftRouteActivationTracker } from './craft-route-activation';
import type {
  CraftNavigationExtras,
  CraftRouter,
  CraftRouterLinkInput,
  CraftUrlTree,
} from './craft-router';
import {
  ɵcraftPendingLinks,
  type PendingLink,
} from './craft-router-link-pending';
import { ɵinjectCraftRouterRuntime } from './craft-router-tokens';
import { ɵwithViewTransitionState } from './craft-view-transition';

/** The link itself: its address, `aria-current`, preload and plain clicks. */
export function ɵmountCraftRouterLink(
  context: CraftNodeDirectiveContext<Readonly<Record<never, never>>>,
  link: {
    /** Where the link leads; read again when what it reads changes. */
    readonly read: () => CraftRouterLinkInput | null | undefined;
    /** Whether a plain click goes to the previous page, when there is one. */
    readonly goesBack?: () => boolean;
    /** Sends the browser back on a plain click: `true` when it did. */
    readonly leave?: () => boolean;
  },
): () => void {
  const router = ɵinjectCraftRouterRuntime() as CraftRouter;
  let currentInput: CraftRouterLinkInput | null | undefined;
  let currentUrlTree: CraftUrlTree | undefined;

  // Nothing waits on a server: the attribute is for the browser alone.
  const pendingLinks =
    ɵinjectCraftPlatform()?.kind === 'server'
      ? undefined
      : ɵcraftPendingLinks(ɵinjectCraftRouteActivationTracker(), router);
  const pendingLink: PendingLink = {
    href: () => currentUrlTree?.toString(),
    goesBack: link.goesBack,
    element: context.element,
    set: (pending) =>
      pending
        ? context.renderer.setAttribute(
            context.element,
            'data-status',
            'pending',
          )
        : context.renderer.removeAttribute(context.element, 'data-status'),
  };
  const removePendingLink = pendingLinks?.register(pendingLink);

  const syncAriaCurrent = () => {
    pendingLinks?.sync(pendingLink);
    if (!currentUrlTree) {
      context.renderer.removeAttribute(context.element, 'aria-current');
      return;
    }
    const active = router.isActive(currentUrlTree, {
      paths: 'exact',
      queryParams: 'ignored',
      fragment: 'ignored',
      matrixParams: 'ignored',
    });
    if (active) {
      context.renderer.setAttribute(context.element, 'aria-current', 'page');
    } else {
      context.renderer.removeAttribute(context.element, 'aria-current');
    }
  };

  const leadNowhere = () => {
    currentInput = undefined;
    currentUrlTree = undefined;
    context.renderer.removeAttribute(context.element, 'href');
    syncAriaCurrent();
  };

  const hrefEffect = ɵinjectCraftNodeEffectFactoryIn(context.injector)(
    'router-link-href',
    () => {
      currentInput = link.read();

      if (!currentInput) {
        leadNowhere();
        return;
      }

      currentUrlTree = router.createUrlTree(currentInput);
      if (currentInput.preload === 'render') {
        void router.preload(currentUrlTree);
      }
      context.renderer.setAttribute(
        context.element,
        'href',
        router.serializeUrl(currentUrlTree),
      );
      syncAriaCurrent();
    },
    leadNowhere,
  );

  const navigation = router.events.subscribe((event) => {
    if (event.type === 'NavigationEnd') syncAriaCurrent();
  });

  let intentTimer: ReturnType<typeof setTimeout> | undefined;
  const cancelIntent = () => clearTimeout(intentTimer);
  const startIntent = () => {
    if (currentInput?.preload !== 'intent' || !currentUrlTree) return;
    cancelIntent();
    const tree = currentUrlTree;
    intentTimer = setTimeout(
      () => void router.preload(tree),
      currentInput.preloadDelay ?? 50,
    );
  };
  const removeIntentListeners = [
    context.renderer.listen(context.element, 'mouseenter', startIntent),
    context.renderer.listen(context.element, 'focus', startIntent),
    context.renderer.listen(context.element, 'touchstart', startIntent),
    context.renderer.listen(context.element, 'mouseleave', cancelIntent),
    context.renderer.listen(context.element, 'blur', cancelIntent),
  ];

  const removeClickListener = context.renderer.listen(
    context.element,
    'click',
    (event) => {
      const mouseEvent = event as MouseEvent;
      if (
        !currentInput ||
        !currentUrlTree ||
        !shouldHandleCraftRouterLinkClick(mouseEvent, context.element)
      ) {
        return;
      }

      mouseEvent.preventDefault();
      // A later click of the same multi-click, on a link that goes back: the
      // page it reaches may show that link again under the pointer.
      if (mouseEvent.detail > 1 && link.goesBack?.()) return;
      if (link.leave?.()) {
        pendingLinks?.followBack(context.element.ownerDocument.defaultView);
        return;
      }
      void router.navigateByUrl(
        currentUrlTree,
        getNavigationBehaviorOptions(currentInput),
      );
    },
    // Intercept before a user click handler can synchronously destroy the
    // anchor (for example, a menu item that closes its containing panel).
    { capture: true },
  );
  return () => {
    cancelIntent();
    removePendingLink?.();
    for (const remove of removeIntentListeners) remove();
    removeClickListener();
    navigation.unsubscribe();
    hrefEffect.destroy();
  };
}

export function shouldHandleCraftRouterLinkClick(
  event: MouseEvent,
  element: Element,
): boolean {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.metaKey
  ) {
    return false;
  }

  const target = element.getAttribute('target');
  if (target && target.toLowerCase() !== '_self') return false;
  if (element.hasAttribute('download')) return false;
  if (
    element.hasAttribute('disabled') ||
    element.getAttribute('aria-disabled') === 'true'
  ) {
    return false;
  }
  return true;
}

function getNavigationBehaviorOptions(
  input: CraftRouterLinkInput,
): CraftNavigationExtras {
  return {
    replaceUrl: input.replaceUrl,
    skipLocationChange: input.skipLocationChange,
    state: ɵwithViewTransitionState(input, input.state),
  };
}
