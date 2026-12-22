// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ComponentDepsCarrier } from '@craft-ts/core';
import type { Equal, Expect } from 'test-type';
import type {
  CraftNodeChildrenDependencies,
  CraftNodeDependencies,
} from './vnode';

type TranslationReader = (() => Generator<unknown, string, unknown>) &
  ComponentDepsCarrier<{
    ClientCurrency: { readonly output: { readonly code: string } };
  }>;

type ExtractedDependencies = CraftNodeChildrenDependencies<TranslationReader>;
type _TranslationReaderDependenciesBubbleToTemplate = Expect<
  Equal<keyof ExtractedDependencies, 'ClientCurrency'>
>;

// A reader bound to an attribute is rendered like a text child, so it must
// reach the component contract the same way.
type AttributeDependencies = CraftNodeDependencies<
  { readonly title: TranslationReader },
  readonly []
>;
type _AttributeReaderDependenciesBubbleToTemplate = Expect<
  Equal<keyof AttributeDependencies, 'ClientCurrency'>
>;

type PropsAndChildrenDependencies = CraftNodeDependencies<
  { readonly title: TranslationReader; readonly id: 'order' },
  readonly [TranslationReader]
>;
type _PropsAndChildrenAreMerged = Expect<
  Equal<keyof PropsAndChildrenDependencies, 'ClientCurrency'>
>;

type PlainPropsCarryNothing = CraftNodeDependencies<
  { readonly id: 'order'; readonly hidden: true },
  readonly []
>;
type _PlainPropsCarryNothing = Expect<
  Equal<keyof PlainPropsCarryNothing, never>
>;

describe('template dependency carriers', () => {
  it('keeps the compile-time assertion executable as a Vitest module', () => {
    expect(true).toBe(true);
  });
});

import type { ForNode } from './vnode';
import type { InputValue } from '../types';
type _ForRenderIndexIsReader = Expect<
  Equal<Parameters<ForNode['itemTemplate']>[1], InputValue<number>>
>;
type _ForTrackIndexIsNumber = Expect<
  Equal<Parameters<ForNode['track']>[1], number>
>;

import type { CraftNode, CraftNodeChildren, ElementNode } from './vnode';
import type { ShownState } from '../pending-node';

// The open union is closed with `any` children so that it is not defined in
// terms of itself; what it accepts must not move because of that.
type ElementAsking<Sources extends string> = ElementNode<
  {},
  'button',
  Readonly<Record<string, unknown>>,
  'Save',
  undefined,
  never,
  never,
  never,
  Sources
>;
type IsCraftNode<Node> = [Node] extends [CraftNode] ? true : false;
type _PlainElementIsCraftNode = Expect<
  Equal<IsCraftNode<ElementAsking<never>>, true>
>;
type _ElementShowingItsLoadingIsCraftNode = Expect<
  Equal<IsCraftNode<ElementAsking<ShownState<'save', 'loading'>>>, true>
>;
type _UnansweredDemandIsNotCraftNode = Expect<
  Equal<IsCraftNode<ElementAsking<'save'>>, false>
>;
type _OpenElementKeepsItsChildrenType = Expect<
  Equal<
    Extract<CraftNode, { readonly kind: 'element' }>['children'],
    CraftNodeChildren
  >
>;
