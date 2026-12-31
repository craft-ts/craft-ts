/**
 * The answer of a navigation, or `undefined` once `limitMs` has passed. A page
 * can wait for ever: a tool never does. With `0`, only a navigation refused at
 * once answers `false`.
 */
export function ɵcraftNavigationWithin<Answer>(
  answer: Answer | PromiseLike<Answer>,
  limitMs: number,
): Promise<Answer | undefined> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    Promise.resolve(answer),
    new Promise<undefined>((done) => {
      timer = setTimeout(() => done(undefined), limitMs);
    }),
  ]).finally(() => clearTimeout(timer));
}
