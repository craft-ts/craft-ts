/**
 * What the person entered into a server rendered field before the page was
 * hydrated. The bindings write the state over it, so it is read before the
 * mount and entered again once every listener is attached: the field keeps it
 * and the application hears it, as it would have a moment later.
 */

/** A field Craft rendered: the only ones that can have a binding or a listener. */
const FIELDS =
  'input[data-craft-hk], textarea[data-craft-hk], select[data-craft-hk]';

/** Nothing the person can fill in. */
const NOT_ENTERED: ReadonlySet<string> = new Set([
  'button',
  'hidden',
  'image',
  'reset',
  'submit',
]);

type Replay = () => void;

/** Reads the fields the person changed; call the result after the mount. */
export function capturePreHydrationInput(host: Element): Replay {
  // Portals render outside the host, under the same hydration identity.
  const rootKey = host.getAttribute('data-craft-hk');
  const replays: Replay[] = [];
  for (const field of host.ownerDocument.querySelectorAll(FIELDS)) {
    const key = field.getAttribute('data-craft-hk') ?? '';
    if (!host.contains(field) && !key.startsWith(`${rootKey}/`)) continue;
    const replay =
      field.localName === 'select'
        ? captureSelect(field as HTMLSelectElement)
        : field.localName === 'textarea'
          ? captureText(
              field as HTMLTextAreaElement,
              (field as HTMLTextAreaElement).defaultValue.replace(
                /\r\n?/g,
                '\n',
              ),
            )
          : captureInput(field as HTMLInputElement);
    if (replay) {
      // A field the hydration replaced is not the one the person filled in.
      replays.push(() => {
        if (field.isConnected) replay();
      });
    }
  }
  return () => replays.forEach((replay) => replay());
}

function captureInput(field: HTMLInputElement): Replay | undefined {
  const type = field.type;
  if (NOT_ENTERED.has(type)) return undefined;
  if (type === 'file') {
    return field.files?.length ? () => announce(field) : undefined;
  }
  if (type === 'checkbox' || type === 'radio') {
    const wanted = field.checked;
    // The other radios of a group follow the one that was chosen.
    if (wanted === field.defaultChecked || (type === 'radio' && !wanted)) {
      return undefined;
    }
    // A click toggles and fires `click`, `input` and `change`, whichever the
    // application listens to.
    return () => {
      field.checked = !wanted;
      field.click();
    };
  }
  return captureText(field, valueAsServed(field));
}

/**
 * The value the browser gives this field from its HTML alone: it rounds a
 * range, names a colour and trims an address.
 */
function valueAsServed(field: HTMLInputElement): string {
  const served = field.ownerDocument.createElement('input');
  served.type = field.type;
  for (const name of field.getAttributeNames()) {
    if (name !== 'type' && name !== 'value') {
      served.setAttribute(name, field.getAttribute(name) ?? '');
    }
  }
  const value = field.getAttribute('value');
  if (value !== null) served.setAttribute('value', value);
  return served.value;
}

function captureText(
  field: HTMLInputElement | HTMLTextAreaElement,
  served: string,
): Replay | undefined {
  const wanted = field.value;
  if (wanted === served) return undefined;
  return () => {
    if (field.value !== wanted) field.value = wanted;
    announce(field);
  };
}

function captureSelect(field: HTMLSelectElement): Replay | undefined {
  const options = [...field.options];
  let served = options.filter((option) => option.defaultSelected);
  if (!field.multiple) {
    // Without `selected` in the HTML, a list of one line shows its first option.
    const shown = served.at(-1) ?? (field.size <= 1 ? options[0] : undefined);
    served = shown ? [shown] : [];
  }
  const chosen = options.filter((option) => option.selected);
  if (
    chosen.length === served.length &&
    chosen.every((option) => served.includes(option))
  ) {
    return undefined;
  }
  const wanted = new Set(chosen.map((option) => option.value));
  return () => {
    for (const option of field.options) {
      option.selected = wanted.has(option.value);
    }
    announce(field);
  };
}

/** The events of a filled field, `input` then `change`. */
function announce(field: Element): void {
  const view = field.ownerDocument.defaultView;
  if (!view) return;
  field.dispatchEvent(new view.Event('input', { bubbles: true }));
  field.dispatchEvent(new view.Event('change', { bubbles: true }));
}
