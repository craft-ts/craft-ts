/** Read a form control value without asserting the DOM event target type. */
export function eventValue(event: Event): string {
  const target = event.target;
  if (target && 'value' in target && typeof target.value === 'string') {
    return target.value;
  }
  return '';
}

/** The `name` field of the form a `submit` event comes from. */
export function submittedField(event: Event, name: string): string {
  const target = event.target;
  if (!(target instanceof HTMLFormElement)) return '';
  const value = new FormData(target).get(name);
  return typeof value === 'string' ? value : '';
}
