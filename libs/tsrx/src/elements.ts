/**
 * Balises qui ont un constructeur dans l'hyperscript. `elements.spec.ts`
 * compare cette liste à `libs/component/src/lib/hyperscript.ts`.
 */
export const ELEMENTS: ReadonlySet<string> = new Set(
  (
    'a article aside button div footer form h1 h2 h3 h4 h5 h6 header i img ' +
    'input label li main nav ol option p pre section select small span strong ' +
    'textarea ul dialog fieldset legend table thead tbody tr th td caption ' +
    'details summary figure figcaption iframe area svg path circle ellipse g ' +
    'line polygon polyline rect defs use foreignObject heading'
  ).split(' '),
);
