/** Remplace un texte présent : absent, le cas mesuré serait la page intacte. */
export function replaced(source, from, to) {
  if (!source.includes(from)) throw new Error(`introuvable : ${from}`);
  return source.replace(from, () => to);
}
