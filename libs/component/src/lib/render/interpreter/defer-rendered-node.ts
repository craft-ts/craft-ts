/**
 * The defer rendered node: renders its placeholder, then its content once
 * its trigger (idle, viewport, interaction, timer, condition) fires.
 */

import {
  ɵdestroyCraftOwner,
  ɵinjectCraftDomEventHooks,
  ɵinjectCraftTemporalRuntime,
  ɵregisterCraftDeferReplayTarget,
  ɵcaptureCraftReplayTarget,
  ɵinjectDebugSessionRecorder,
  ɵinjectCorrelationIdService,
  ɵcurrentCorrelationId,
  ɵcurrentReserve,
  ɵwhenAwake,
} from '@craft-ts/core/internal';
import {
  craftLazy,
  type CraftDomEvent,
  type TemporalTaskHandle,
  isCraftReplaying,
  runInCraftContext,
} from '@craft-ts/core';
import { executeCraftComponentFactoryAsync } from '../../factory-runtime';
import type { CraftNode, DeferNode } from '../vnode';
import {
  type NativeNode,
  type NativeParent,
  type NativeElement,
  domView,
} from './host-nodes';
import { repeatedItemOf, type RenderContext } from './render-context';
import { renderDeferChildren } from './template-bindings';
import type { RenderedNode } from './rendered-children';
import { interactionName, executeDomEventHooks } from './element-attributes';
import {
  type FragmentRenderedNode,
  createFragment,
} from './fragment-rendered-nodes';

export class DeferRenderedNode implements RenderedNode {
  readonly kind = 'defer';
  private view: FragmentRenderedNode;
  private state: 'placeholder' | 'loading' | 'loaded' | 'error' = 'placeholder';
  private destroyed = false;
  private triggerCleanup: (() => void) | undefined;
  private triggerTimer: TemporalTaskHandle | undefined;
  private loadedValue: unknown;
  private loadError: unknown;
  /** The reserve of the kept view around the block, if any. */
  private readonly reserve = ɵcurrentReserve();
  private cancelShow: (() => void) | undefined;
  private readonly replayTargetId: string;
  private readonly unregisterReplayTarget: () => void;

  private node: DeferNode<unknown>;
  private readonly parent: NativeParent;
  private readonly context: RenderContext;

  constructor(
    node: DeferNode<unknown>,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.node = node;
    this.parent = parent;
    this.context = context;
    this.view = createFragment(
      parent,
      before,
      context,
      node.placeholder
        ? renderDeferChildren(context, 'placeholder', node.placeholder)
        : [],
      'craft-defer',
    );
    const triggerElement = this.firstElementInView();
    const replayTarget = triggerElement
      ? ɵcaptureCraftReplayTarget(domView(triggerElement))
      : undefined;
    const registration = ɵregisterCraftDeferReplayTarget(
      replayTarget
        ? [
            ...replayTarget.componentPath,
            ...replayTarget.localTargetPath.map(String),
          ]
        : [...context.identity.path, 'defer'],
      () => this.startLoad('replay', true),
      replayTarget?.stability !== 'unstable' &&
        context.replayTargetStable !== false,
    );
    this.replayTargetId = registration.id;
    this.unregisterReplayTarget = registration.unregister;
    // Replay drives this node from its recorded activation step. Installing
    // native or browser triggers here would race that step and run the loader
    // twice.
    if (!isCraftReplaying()) this.installTrigger();
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'defer' || node.loader !== this.node.loader) {
      return false;
    }
    this.node = node;
    if (this.state === 'loaded') {
      this.view.patchChildren(
        renderDeferChildren(this.context, 'resolve', this.node.resolve, [
          this.loadedValue,
        ]),
      );
    } else if (this.state === 'error') {
      this.view.patchChildren(
        this.node.error
          ? renderDeferChildren(this.context, 'error', this.node.error, [
              this.loadError,
            ])
          : [],
      );
    } else if (this.state === 'loading') {
      this.view.patchChildren(
        this.node.loading
          ? renderDeferChildren(this.context, 'loading', this.node.loading)
          : this.node.placeholder
            ? renderDeferChildren(
                this.context,
                'placeholder',
                this.node.placeholder,
              )
            : [],
      );
    } else {
      this.view.patchChildren(
        this.node.placeholder
          ? renderDeferChildren(
              this.context,
              'placeholder',
              this.node.placeholder,
            )
          : [],
      );
    }
    return true;
  }

  private installTrigger(): void {
    if (this.node.trigger === 'immediate') {
      this.startLoad('immediate');
      return;
    }

    if (this.node.trigger === 'idle') {
      const cancelIdle = this.context.renderer.whenIdle?.(this.parent, () =>
        this.startLoad('idle'),
      );
      if (cancelIdle) {
        this.triggerCleanup = cancelIdle;
      } else {
        this.triggerTimer = ɵinjectCraftTemporalRuntime().schedule(
          () => this.startLoad('idle'),
          0,
          {
            kind: 'defer-trigger',
            owner: this.context.componentName,
          },
        );
        this.triggerCleanup = () => this.triggerTimer?.cancel();
      }
      return;
    }

    if (this.node.trigger === 'viewport') {
      const target = this.firstElementInView();
      const cancelVisible = target
        ? this.context.renderer.whenVisible?.(target, () =>
            this.startLoad('viewport'),
          )
        : undefined;
      if (cancelVisible) {
        this.triggerCleanup = cancelVisible;
        return;
      }
    }

    if (this.node.trigger === 'interaction') {
      const renderer = this.context.renderer;
      const target = this.firstElementInView() ?? this.parent;
      const start = (event?: Event) => {
        if (event && event.type === 'keydown') {
          const key = (event as KeyboardEvent).key;
          if (key !== 'Enter' && key !== ' ') return;
          event.preventDefault();
        }
        if (event && renderer.isElement(target)) {
          const tag = renderer.tagOf(target);
          const localName =
            renderer.attributeOf(target, 'data-craft-name') ?? undefined;
          const hooks = ɵinjectCraftDomEventHooks(this.context.injector);
          const interaction: CraftDomEvent = {
            event,
            eventName: event.type,
            element: domView(target),
            elementTag: tag,
            elementName: localName,
            componentName: this.context.componentName,
            interactionName: interactionName(
              event.type,
              tag,
              localName,
              this.context.componentName,
            ),
            repeatedItem: repeatedItemOf(this.context),
          };
          runInCraftContext(this.context.injector, () =>
            executeDomEventHooks(hooks, interaction, () =>
              this.startLoad('interaction'),
            ),
          );
          return;
        }
        this.startLoad('interaction');
      };
      if (renderer.isElement(target)) {
        const tag = renderer.tagOf(target);
        const interactive =
          tag === 'button' ||
          tag === 'a' ||
          tag === 'input' ||
          tag === 'select' ||
          tag === 'textarea';
        if (!interactive) {
          if (renderer.attributeOf(target, 'tabindex') === null) {
            this.context.renderer.setAttribute(target, 'tabindex', '0');
          }
          if (!renderer.attributeOf(target, 'role')) {
            this.context.renderer.setAttribute(target, 'role', 'button');
          }
        }
      }
      const clickCleanup = this.context.renderer.listen(target, 'click', start);
      const keyCleanup = this.context.renderer.listen(target, 'keydown', start);
      this.triggerCleanup = () => {
        clickCleanup();
        keyCleanup();
      };
      return;
    }

    this.triggerTimer = ɵinjectCraftTemporalRuntime().schedule(
      () => this.startLoad(this.node.trigger),
      0,
      {
        kind: 'defer-trigger',
        owner: this.context.componentName,
      },
    );
    this.triggerCleanup = () => this.triggerTimer?.cancel();
  }

  private firstElementInView(): NativeElement | undefined {
    const renderer = this.context.renderer;
    let current = renderer.nextOf(this.view.firstNode());
    while (current && current !== this.view.lastNode()) {
      if (renderer.isElement(current)) {
        return current;
      }
      current = renderer.nextOf(current);
    }
    return undefined;
  }

  private setBusy(busy: boolean): void {
    const target = this.firstElementInView();
    if (!target) return;
    if (busy) {
      this.context.renderer.setAttribute(target, 'aria-busy', 'true');
    } else {
      this.context.renderer.removeAttribute(target, 'aria-busy');
    }
  }

  private startLoad(
    trigger: string,
    replay = false,
  ): Promise<'loaded' | 'error'> {
    if (this.state !== 'placeholder' || this.destroyed) {
      return Promise.resolve('error');
    }
    if (isCraftReplaying() && !replay) return Promise.resolve('error');
    const session = runInCraftContext(this.context.injector, () =>
      ɵinjectDebugSessionRecorder(),
    );
    const activation =
      session && !replay
        ? session.capture('defer', 'started', {
            name: trigger,
            ...(trigger === 'interaction'
              ? {
                  correlationId: runInCraftContext(
                    this.context.injector,
                    () =>
                      ɵcurrentCorrelationId(ɵinjectCorrelationIdService()) ??
                      undefined,
                  ),
                }
              : {}),
            payload: { targetId: this.replayTargetId, trigger },
          })
        : undefined;
    this.state = 'loading';
    this.triggerCleanup?.();
    this.triggerCleanup = undefined;
    this.show(() => {
      this.setBusy(true);
      this.view.patchChildren(
        this.node.loading
          ? renderDeferChildren(this.context, 'loading', this.node.loading)
          : this.node.placeholder
            ? renderDeferChildren(
                this.context,
                'placeholder',
                this.node.placeholder,
              )
            : [],
      );
    });

    const loader = this.node.loader;
    return executeCraftComponentFactoryAsync(
      function* () {
        return yield* craftLazy(loader);
      },
      [],
      this.context.injector,
    )
      .then((settled): 'loaded' | 'error' => {
        if (this.destroyed) {
          return 'error';
        }
        if (settled.kind === 'shortCircuit') {
          this.state = 'error';
          this.loadError = settled.exception;
          this.show(() => {
            this.view.patchChildren(
              this.node.error
                ? renderDeferChildren(this.context, 'error', this.node.error, [
                    settled.exception,
                  ])
                : [],
            );
            this.setBusy(false);
          });
          if (activation)
            session?.capture('defer', 'failed', {
              name: trigger,
              operationId: activation.id,
              payload: {
                targetId: this.replayTargetId,
                activationEventId: activation.id,
                outcome: 'error',
              },
              response: settled.exception,
            });
          return 'error';
        }

        this.state = 'loaded';
        this.loadedValue = settled.value;
        this.show(() => {
          this.view.patchChildren(
            renderDeferChildren(this.context, 'resolve', this.node.resolve, [
              settled.value,
            ]),
          );
          this.setBusy(false);
        });
        if (activation)
          session?.capture('defer', 'succeeded', {
            name: trigger,
            operationId: activation.id,
            payload: {
              targetId: this.replayTargetId,
              activationEventId: activation.id,
              outcome: 'loaded',
            },
          });
        return 'loaded';
      })
      .catch((error: unknown): 'loaded' | 'error' => {
        if (!this.destroyed) {
          this.state = 'error';
          this.loadError = error;
          this.show(() => {
            this.view.patchChildren(
              this.node.error
                ? renderDeferChildren(this.context, 'error', this.node.error, [
                    error,
                  ])
                : [],
            );
            this.setBusy(false);
          });
        }
        if (activation)
          session?.capture('defer', 'failed', {
            name: trigger,
            operationId: activation.id,
            payload: {
              targetId: this.replayTargetId,
              activationEventId: activation.id,
              outcome: 'error',
            },
            response: error,
          });
        return 'error';
      });
  }

  /**
   * Writes a state of the block, or waits for the view to be back: a load goes
   * on while its view is held, its result is not written there. Only the last
   * state asked for is written.
   */
  private show(write: () => void): void {
    this.cancelShow?.();
    this.cancelShow = ɵwhenAwake(this.reserve, write);
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.destroyed = true;
        this.cancelShow?.();
      },
      () => {
        this.unregisterReplayTarget();
      },
      () => {
        this.triggerCleanup?.();
      },
      () => {
        this.view.destroy(detached);
      },
    ]);
  }
}
