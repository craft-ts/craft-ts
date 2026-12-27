/**
 * The active layers of a document, the last one on top, and the listeners they
 * share. A document is listened to only while it has a layer.
 */
type Reason = 'escape' | 'outside';

export type ɵDismissLayer = Readonly<{
  element: Element;
  dismiss(reason: Reason, event: Event): void;
}>;

type Stack = {
  readonly layers: ɵDismissLayer[];
  readonly unlisten: () => void;
};

const stacks = new WeakMap<Document, Stack>();

function listen(
  document: Document,
  layers: readonly ɵDismissLayer[],
): () => void {
  /** The layers each pointer in contact will dismiss when released. */
  const presses = new Map<unknown, readonly ɵDismissLayer[]>();
  const pointer = (event: Event) => Reflect.get(event, 'pointerId') as unknown;

  const down = (event: Event) => {
    // Taken now: the pressed node may be gone by the time it is released.
    const path = event.composedPath();
    const outside: ɵDismissLayer[] = [];
    for (const layer of [...layers].reverse()) {
      if (path.includes(layer.element)) break;
      outside.push(layer);
    }
    presses.set(pointer(event), outside);
  };
  // Released, not pressed: a touch that scrolls is cancelled and dismisses
  // nothing.
  const up = (event: Event) => {
    const outside = presses.get(pointer(event));
    presses.delete(pointer(event));
    for (const layer of outside ?? [])
      if (layers.includes(layer)) layer.dismiss('outside', event);
  };
  const cancel = (event: Event) => {
    presses.delete(pointer(event));
  };
  // Bubbling: a widget inside a layer can keep its Escape.
  const key = (event: Event) => {
    if (
      Reflect.get(event, 'key') !== 'Escape' ||
      event.defaultPrevented ||
      Reflect.get(event, 'isComposing') === true ||
      Reflect.get(event, 'repeat') === true
    )
      return;
    const top = layers.at(-1);
    if (!top) return;
    // Also keeps a native dialog underneath from closing with it.
    event.preventDefault();
    top.dismiss('escape', event);
  };

  document.addEventListener('pointerdown', down, true);
  document.addEventListener('pointerup', up, true);
  document.addEventListener('pointercancel', cancel, true);
  document.addEventListener('keydown', key);
  return () => {
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('pointerup', up, true);
    document.removeEventListener('pointercancel', cancel, true);
    document.removeEventListener('keydown', key);
  };
}

/** @internal Puts a layer on the stack. Returns the function that removes it. */
export function ɵpushDismissLayer(layer: ɵDismissLayer): () => void {
  const document = layer.element.ownerDocument;
  let stack = stacks.get(document);
  if (!stack) {
    const layers: ɵDismissLayer[] = [];
    stack = { layers, unlisten: listen(document, layers) };
    stacks.set(document, stack);
  }
  const { layers, unlisten } = stack;
  // A menu activated after its submenu still goes underneath it.
  const child = layers.findIndex((other) =>
    layer.element.contains(other.element),
  );
  layers.splice(child < 0 ? layers.length : child, 0, layer);
  return () => {
    const index = layers.indexOf(layer);
    if (index < 0) return;
    layers.splice(index, 1);
    if (layers.length > 0) return;
    unlisten();
    stacks.delete(document);
  };
}
