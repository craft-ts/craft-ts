/**
 * The answer of a navigation, or `undefined` once `limitMs` has passed. A page
 * can wait for ever: a tool never does. With `0`, only a navigation refused at
 * once answers `false`.
 */
export async function ɵcraftNavigationWithin(
  answer: unknown,
  limitMs: number,
): Promise<unknown> {
  let answered: unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: () => void = () => undefined;
  const late = new Promise<void>((done) => {
    stop = done;
    timer = setTimeout(done, limitMs);
  });
  const read = async () => {
    answered = await answer;
    stop();
  };
  try {
    await Promise.race([read(), late]);
  } finally {
    clearTimeout(timer);
  }
  return answered;
}
