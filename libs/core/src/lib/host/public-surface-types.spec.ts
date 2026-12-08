import type { SignalSource, YieldableReactiveValue } from '@craft-ts/core';
import { expect, it } from 'vitest';

type _Assert = YieldableReactiveValue<number, 'n'>;
type AssertAssignable<Expected, Actual extends Expected> = Actual;
type _SignalSourceStaysYieldable = AssertAssignable<
  YieldableReactiveValue<number | undefined, string>,
  SignalSource<number>
>;
// Craft owns these four outright now — they name generic concepts an app
// authors against (a value that changes, a teardown hook, a way to register
// something, a handle to stop an effect), not Angular ones. The public index
// exports them on purpose; importing them here is the assertion.
import type { DestroyRef, EffectRef, Provider, Signal } from '@craft-ts/core';
type _CraftOwnedSurface = [Signal<number>, DestroyRef, Provider, EffectRef];

// The Craft DI vocabulary: an injector, its providers, a way to run in its
// context and to start the application.
import type {
  CraftInjector,
  CraftProviders,
  isCraftDevMode,
  provideAppStart,
  runInCraftContext,
} from '@craft-ts/core';
type _CraftDiSurface = [
  CraftInjector,
  CraftProviders,
  typeof isCraftDevMode,
  typeof provideAppStart,
  typeof runInCraftContext,
];

// @ts-expect-error Angular Injector must not leak from the public index
import type { Injector } from '@craft-ts/core';
// @ts-expect-error Angular EnvironmentInjector must not leak from the public index
import type { EnvironmentInjector } from '@craft-ts/core';
// @ts-expect-error Angular InjectionToken must not leak from the public index
import type { InjectionToken } from '@craft-ts/core';
// @ts-expect-error Angular ElementRef must not leak from the public index
import type { ElementRef } from '@craft-ts/core';
// @ts-expect-error Angular APP_INITIALIZER must not leak from the public index
import type { APP_INITIALIZER } from '@craft-ts/core';
// @ts-expect-error Angular provideAppInitializer must not leak from the public index
import type { provideAppInitializer } from '@craft-ts/core';
// @ts-expect-error Angular EnvironmentProviders must not leak from the public index
import type { EnvironmentProviders } from '@craft-ts/core';
// @ts-expect-error Angular runInInjectionContext must not leak from the public index
import type { runInInjectionContext } from '@craft-ts/core';
// @ts-expect-error Angular isDevMode must not leak from the public index
import type { isDevMode } from '@craft-ts/core';
// @ts-expect-error Angular Type must not leak from the public index
import type { Type } from '@craft-ts/core';
// @ts-expect-error Angular HttpClient must not leak from the public index
import type { HttpClient } from '@craft-ts/core';
// @ts-expect-error Angular HttpParams must not leak from the public index
import type { HttpParams } from '@craft-ts/core';
// @ts-expect-error Angular ApplicationConfig must not leak from the public index
import type { ApplicationConfig } from '@craft-ts/core';
// @ts-expect-error The raw host signal marker is internal
import type { RAW_REACTIVE_VALUE } from '@craft-ts/core';

it('keeps Craft readers public without exporting Angular Signal', () => {
  expect(true).toBe(true);
});
