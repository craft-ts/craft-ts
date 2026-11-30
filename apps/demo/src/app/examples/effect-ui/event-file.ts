/** Read the first file picked in a file input without asserting the DOM event target type. */
export function eventFile(event: Event): File | undefined {
  const target = event.target;
  return target instanceof HTMLInputElement
    ? (target.files?.item(0) ?? undefined)
    : undefined;
}
