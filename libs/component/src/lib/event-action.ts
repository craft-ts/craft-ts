import {
  craftNodeDirective,
  type CraftCallbackYields,
  type CraftNodeDirective,
  type CraftNodeDirectiveYieldsCarrier,
} from '@craft-ts/core';

export const EVENT_ACTION = Symbol('craft-event-action');

export type EventActionOptions<
  EventType extends Event = Event,
  Result = unknown,
> = {
  readonly action: (event: EventType) => Result;
  readonly preventDefault?: boolean;
  readonly stopPropagation?: boolean;
  readonly stopImmediatePropagation?: boolean;
};

export type EventActions = {
  readonly [Name in keyof GlobalEventHandlersEventMap]?: EventActionOptions<
    GlobalEventHandlersEventMap[Name]
  >;
};

/** The same actions, keeping what each one returns under the name of its event. */
type EventActionsReturning<Results> = {
  readonly [Name in keyof Results &
    keyof GlobalEventHandlersEventMap]?: EventActionOptions<
    GlobalEventHandlersEventMap[Name],
    Results[Name]
  >;
};

type EventActionYields<Results> = {
  [Name in keyof Results]: CraftCallbackYields<Results[Name]>;
}[keyof Results];

export type EventActionDirective<Yielded = never> = CraftNodeDirective<
  Readonly<Record<never, never>>
> &
  CraftNodeDirectiveYieldsCarrier<Yielded> & {
    readonly [EVENT_ACTION]: EventActions;
  };

/**
 * Binds an action and its DOM event modifiers to the same element listener.
 *
 * A service read by an action has to be provided, like one read by an ordinary
 * event attribute.
 */
export function eventAction<
  Results extends { readonly [Name in keyof EventActions]?: unknown },
>(
  actions: EventActionsReturning<Results> & EventActions,
): EventActionDirective<EventActionYields<Results>> {
  const directive = craftNodeDirective<Readonly<Record<never, never>>>(
    'eventAction',
    [],
    () => undefined,
  ) as EventActionDirective;
  Object.defineProperty(directive, EVENT_ACTION, { value: actions });
  return directive;
}

export function isEventActionDirective(
  value: unknown,
): value is EventActionDirective {
  return typeof value === 'function' && EVENT_ACTION in value;
}
