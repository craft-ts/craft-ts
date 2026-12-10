import type { Rule, SourceCode } from 'eslint';

type Node = Rule.Node;

export type ProviderOperatorName = 'withProviders' | 'withDynamicProviders';

export declare function providerOperatorName(
  name: string | undefined,
  moduleName: string,
): ProviderOperatorName | undefined;
export declare function collectProvidedServices(
  componentCall: Node,
  names: Set<string>,
  sourceCode: SourceCode,
): void;
export declare function providerOperatorOf(
  callee: Node,
  sourceCode: SourceCode,
): ProviderOperatorName | undefined;
