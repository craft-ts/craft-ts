import type ts from 'typescript';

export interface ModuleSpecifier {
  readonly text: string;
  readonly runtime: boolean;
}

export declare function loadsAtRunTime(
  node: ts.ImportDeclaration | ts.ExportDeclaration,
): boolean;

export declare function specifiersOfSource(
  fileName: string,
  text: string,
): readonly ModuleSpecifier[];

export declare function packagesOfEntry(
  entry: string,
  options?: { readonly typesToo?: boolean },
): Map<string, string>;

export declare function modulesOfEntry(entry: string): Set<string>;

export declare const CRAFT_RENDERER_PACKAGE: RegExp;
