import {
  abstract,
  catchTag,
  craftException,
  craftGen,
  craftService,
  drag,
  longPress,
  swipe,
  type ComponentDepsOf,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { catchNode } from './catch-node';
import { craftComponent, type ComponentTemplateErrors } from './component';
import { eventAction } from './event-action';
import { button, div, p } from './hyperscript';

// The handler of a node directive raises like the handler of a `click`: the
// exception has to be caught inside the handler.

declare const flag: boolean;

const refuse = craftGen(function* () {
  return craftException({ _tag: 'REFUSED' });
});
const expire = craftGen(function* () {
  return craftException({ _tag: 'EXPIRED' });
});

type Raised<Node> =
  ComponentTemplateErrors<() => Node> extends {
    readonly ERROR_handler_exception_must_be_caught_in_the_handler: infer Tag;
  }
    ? Tag
    : never;

describe('the exceptions of a node directive handler', () => {
  it('are those of the same handler on a click', () => {
    const click = button({ click: () => refuse() }, 'x');
    const nodes = {
      drag: div('x').pipe(drag({ onDrop: () => refuse() })),
      dragStart: div('x').pipe(drag({ onDragStart: () => refuse() })),
      swipe: div('x').pipe(swipe({ onSwipe: () => refuse() })),
      longPress: div({ onLongPress: () => refuse() }, 'x').pipe(longPress),
      eventAction: div('x').pipe(
        eventAction({ click: { action: () => refuse() } }),
      ),
    };
    expectTypeOf<Raised<typeof click>>().toEqualTypeOf<'REFUSED'>();
    expectTypeOf<Raised<typeof nodes.drag>>().toEqualTypeOf<'REFUSED'>();
    expectTypeOf<Raised<typeof nodes.dragStart>>().toEqualTypeOf<'REFUSED'>();
    expectTypeOf<Raised<typeof nodes.swipe>>().toEqualTypeOf<'REFUSED'>();
    expectTypeOf<Raised<typeof nodes.longPress>>().toEqualTypeOf<'REFUSED'>();
    expectTypeOf<Raised<typeof nodes.eventAction>>().toEqualTypeOf<'REFUSED'>();
  });

  it('are refused', () => {
    // @ts-expect-error 'REFUSED' must be caught in the handler
    craftComponent('Swipe', () =>
      div('x').pipe(swipe({ onSwipe: () => refuse() })),
    );
    // @ts-expect-error 'REFUSED' must be caught in the handler
    craftComponent('Drag', () =>
      div('x').pipe(drag({ onDrop: () => refuse() })),
    );
    // @ts-expect-error 'REFUSED' must be caught in the handler
    craftComponent('EventAction', () =>
      div('x').pipe(eventAction({ click: { action: () => refuse() } })),
    );
  });

  it('never reach a catchNode above', () => {
    div([div('x').pipe(swipe({ onSwipe: () => refuse() }))]).pipe(
      // @ts-expect-error nothing rendered here raises 'REFUSED'
      catchNode.exhaustive({ REFUSED: () => p('refused') }),
    );
  });

  it('ask for nothing when the handler catches them', () => {
    const node = div('x').pipe(
      swipe({
        onSwipe: () =>
          refuse().pipe(
            catchTag('REFUSED', function* () {
              return null;
            }),
          ),
      }),
    );
    expectTypeOf<Raised<typeof node>>().toBeNever();
    craftComponent('CaughtInside', () => node);
  });

  it('keep every branch, and add up over the callbacks and pipes', () => {
    const branches = div('x').pipe(
      swipe({ onSwipe: () => (flag ? refuse() : expire()) }),
    );
    const mixed = div('x').pipe(
      swipe({ onSwipe: () => (flag ? refuse() : undefined) }),
    );
    const piped = div('x')
      .pipe(swipe({ onSwipe: () => refuse() }))
      .pipe(drag({ onDrop: () => expire() }));
    const actions = div('x').pipe(
      eventAction({
        click: { action: () => refuse() },
        dblclick: { action: () => (flag ? expire() : 1) },
      }),
    );
    type Both = 'REFUSED' | 'EXPIRED';
    expectTypeOf<Raised<typeof branches>>().toEqualTypeOf<Both>();
    expectTypeOf<Raised<typeof mixed>>().toEqualTypeOf<'REFUSED'>();
    expectTypeOf<Raised<typeof piped>>().toEqualTypeOf<Both>();
    expectTypeOf<Raised<typeof actions>>().toEqualTypeOf<Both>();
  });

  it('are none for a plain value, a promise or nothing', () => {
    const node = div('x')
      .pipe(swipe({ onSwipe: () => 1 }))
      .pipe(drag({ onDrop: async () => 1, onDragStart: () => undefined }))
      .pipe(eventAction({ click: { action: () => undefined } }));
    expectTypeOf<Raised<typeof node>>().toBeNever();
    craftComponent('Plain', () => node);
  });

  it('leave the needs of the handler beside them', () => {
    const { Open } = craftService(
      { name: 'Open', providedIn: 'abstract' },
      abstract<() => void>(),
    );
    const Component = craftComponent('Needs', () =>
      div([
        div('x').pipe(
          swipe({
            onSwipe: function* () {
              (yield* Open())();
              yield* refuse().pipe(
                catchTag('REFUSED', function* () {
                  return null;
                }),
              );
            },
          }),
        ),
      ]),
    );
    type Deps = ComponentDepsOf<typeof Component>;
    expectTypeOf<
      Deps extends { readonly missingProvider: infer Missing }
        ? keyof Missing
        : never
    >().toEqualTypeOf<'Open'>();
  });
});
