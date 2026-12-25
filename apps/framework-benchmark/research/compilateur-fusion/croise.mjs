import { readFileSync } from 'node:fs';
const j = (f) => JSON.parse(readFileSync('tmp/perf-lab/plancher/' + f, 'utf8'));
for (const l of ['page', 'demo']) {
  const cov = new Map(j(`couverture-${l}.json`).map((x) => [x.name, x])),
    inst = j(`instances-${l}.json`);
  let t = 0,
    f = 0,
    h = 0,
    u = 0;
  const non = {},
    inconnus = {};
  for (const list of Object.values(inst))
    for (const n of list) {
      t++;
      const c = cov.get(n);
      if (!c) {
        u++;
        inconnus[n] = (inconnus[n] ?? 0) + 1;
      } else if (!c.why.length) f++;
      else {
        if (
          !c.why.some((w) => w.rule === 5 || w.text.startsWith('fonction du'))
        )
          h++;
        const k = n + ' <- ' + c.why[0].text;
        non[k] = (non[k] ?? 0) + 1;
      }
    }
  const top = (o) =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map((x) => x.reverse().join(' '))
      .join(' | ');
  console.log(
    `${l}: ${t} instances, fondables ${f} (${Math.round((f / t) * 100)} %), hôtes ${h}, hors dossier ${u}\n refus: ${top(non)}\n hors dossier: ${top(inconnus)}`,
  );
  if (l === 'demo')
    for (const [r, list] of Object.entries(inst))
      if (list.length > 19)
        console.log(
          '  ',
          r,
          list.length,
          'fondables',
          list.filter((n) => cov.get(n) && !cov.get(n).why.length).length,
        );
}
