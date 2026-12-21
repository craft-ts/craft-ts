export interface ModuleSpecifier {
  readonly text: string;
  readonly runtime: boolean;
}

/** An ESTree import or export declaration, as `oxc-parser` produces it. */
export interface ModuleDeclarationNode {
  readonly type:
    | 'ImportDeclaration'
    | 'ExportNamedDeclaration'
    | 'ExportAllDeclaration';
  readonly importKind?: 'type' | 'value';
  readonly exportKind?: 'type' | 'value';
  readonly specifiers?: readonly {
    readonly type: string;
    readonly importKind?: 'type' | 'value';
    readonly exportKind?: 'type' | 'value';
  }[];
}

export declare function loadsAtRunTime(node: ModuleDeclarationNode): boolean;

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
