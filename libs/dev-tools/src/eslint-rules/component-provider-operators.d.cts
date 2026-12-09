import type { Rule } from 'eslint';

type Node = Rule.Node;

export declare const COMPONENT_PROVIDER_OPERATORS: readonly string[];
export declare function collectProvidedServices(
  componentCall: Node,
  names: Set<string>,
): void;
