import type { Rule, SourceCode } from 'eslint';

type Node = Rule.Node;

export declare const COMPONENT_PROVIDER_OPERATORS: readonly string[];
export declare function collectProvidedServices(
  componentCall: Node,
  names: Set<string>,
  sourceCode: SourceCode,
): void;
export declare function providerOperatorOf(
  callee: Node,
  sourceCode: SourceCode,
): string | undefined;
