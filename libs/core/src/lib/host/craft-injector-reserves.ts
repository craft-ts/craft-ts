/**
 * What the injector does for reserves (`craft-signal.ts`, `ɵReserve`). A leaf
 * module: `craft-injector.ts` cannot import `craft-signal.ts` without closing
 * an import cycle. The hooks stay `undefined` until a first reserve exists, so
 * an application that keeps no view pays one test.
 */
export type ɵReserveInjector = {
  readonly ɵparent?: ɵReserveInjector | null;
};

export type ɵInjectorReserves = {
  /** A child injector was created: it belongs to the current reserve. */
  adopt(injector: object): void;
  /** Runs a provider factory in the reserve of the injector keeping it. */
  instantiate<T>(injector: ɵReserveInjector, fn: () => T): T;
};

export let ɵinjectorReserves: ɵInjectorReserves | undefined;

export function ɵinstallInjectorReserves(hooks: ɵInjectorReserves): void {
  ɵinjectorReserves = hooks;
}
