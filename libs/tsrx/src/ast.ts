/** Lecture de l'arbre de `@tsrx/core` sans conversion de type. */
export interface Node {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

export function isNode(value: unknown): value is Node {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string' &&
    'start' in value &&
    typeof value.start === 'number' &&
    'end' in value &&
    typeof value.end === 'number'
  );
}

export function prop(node: object, key: string): unknown {
  return Object.entries(node).find(([name]) => name === key)?.[1];
}

export function child(node: object, key: string): Node | undefined {
  const value = prop(node, key);
  return isNode(value) ? value : undefined;
}

export function list(node: object, key: string): Node[] {
  const value = prop(node, key);
  return Array.isArray(value) ? value.filter(isNode) : [];
}

const NOT_CHILDREN = /^(loc|metadata)$|[Cc]omments$/;

/** Tous les nœuds directement sous celui-ci, dans l'ordre de la source. */
export function childNodes(node: Node): Node[] {
  return Object.entries(node)
    .filter(([key]) => !NOT_CHILDREN.test(key))
    .flatMap(([, value]): unknown[] => (Array.isArray(value) ? value : [value]))
    .filter(isNode)
    .sort((left, right) => left.start - right.start);
}
