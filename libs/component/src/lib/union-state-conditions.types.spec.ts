import {
  craftComputed,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { craftComponent, div, ifNode, p } from '../index';
import type { CraftNodeChildrenDependencies } from './render/vnode';

type Draft = { id: string; kind: string };
const noDraft = (): Draft | null => null;

const { Link, provideLink } = craftService(
  { name: 'Link', providedIn: 'toProvide' },
  function* () {
    // The value itself is a union: each member below must stay one type.
    yield* state('link', noDraft(), function* ({ state: value }) {
      yield* craftComputed('is1', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text1', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is2', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text2', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is3', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text3', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is4', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text4', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is5', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text5', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is6', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text6', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is7', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text7', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is8', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text8', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is9', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text9', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is10', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text10', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is11', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text11', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is12', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text12', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is13', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text13', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is14', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text14', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is15', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text15', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is16', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text16', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is17', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text17', function* () {
        return (yield* value())?.id ?? '';
      });
      yield* craftComputed('is18', function* () {
        return (yield* value()) !== null;
      });
      yield* craftComputed('text18', function* () {
        return (yield* value())?.id ?? '';
      });
    });
  },
);

const Conditions = craftComponent('Conditions', () =>
  div([
    ifNode(Link.link.is1, () => p(Link.link.text1)),
    ifNode(Link.link.is2, () => p(Link.link.text2)),
    ifNode(Link.link.is3, () => p(Link.link.text3)),
    ifNode(Link.link.is4, () => p(Link.link.text4)),
    ifNode(Link.link.is5, () => p(Link.link.text5)),
    ifNode(Link.link.is6, () => p(Link.link.text6)),
    ifNode(Link.link.is7, () => p(Link.link.text7)),
    ifNode(Link.link.is8, () => p(Link.link.text8)),
    ifNode(Link.link.is9, () => p(Link.link.text9)),
    ifNode(Link.link.is10, () => p(Link.link.text10)),
    ifNode(Link.link.is11, () => p(Link.link.text11)),
    ifNode(Link.link.is12, () => p(Link.link.text12)),
    ifNode(Link.link.is13, () => p(Link.link.text13)),
    ifNode(Link.link.is14, () => p(Link.link.text14)),
    ifNode(Link.link.is15, () => p(Link.link.text15)),
    ifNode(Link.link.is16, () => p(Link.link.text16)),
    ifNode(Link.link.is17, () => p(Link.link.text17)),
    ifNode(Link.link.is18, () => p(Link.link.text18)),
  ]),
);

describe('a state whose value is a union', () => {
  it('has its members read by many conditions of one template', () => {
    // TS2590 past 16 members when each of them doubled the dependency type.
    const Provided = Conditions.pipe(withProviders(() => [provideLink()]));
    expectTypeOf(Provided).toBeFunction();
  });

  it('still asks for the service its members come from', () => {
    expectTypeOf<
      keyof CraftNodeChildrenDependencies<typeof Link.link.is1>
    >().toEqualTypeOf<'Link'>();
  });

  it('still types each member', () => {
    const read = function* () {
      return {
        is: yield* Link.link.is1(),
        text: yield* Link.link.text1(),
        link: yield* Link.link(),
      };
    };
    type Read =
      ReturnType<typeof read> extends Generator<unknown, infer Output, unknown>
        ? Output
        : never;
    expectTypeOf<Read['is']>().toEqualTypeOf<boolean>();
    expectTypeOf<Read['text']>().toEqualTypeOf<string>();
    expectTypeOf<Read['link']>().toEqualTypeOf<Draft | null>();
    // @ts-expect-error - not a member of the state
    void Link.link.missing;
  });
});
