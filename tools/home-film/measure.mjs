// Measures the times the speedrun film prints, on a project made by `craft create`.
//
//   npx --yes --package @craft-ts/dev-tools craft create my-app --yes
//   cd my-app && npm install && cd ..
//   node tools/home-film/measure.mjs my-app          -> medians of 7 runs, in seconds
//
// Each figure is the wall time of the command a developer runs, from its start to its
// exit (to the "ready" line for the dev server). Copy them into SPLITS in speedrun.html,
// with the machine they were taken on: a film must not print a time nobody measured.
import { spawn, spawnSync } from 'node:child_process';
import { cpus } from 'node:os';
import path from 'node:path';

const project = path.resolve(process.argv[2] ?? '.');
const RUNS = 7;
const bin = (name) => path.join(project, 'node_modules/.bin', name);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const seconds = (start) => Number(process.hrtime.bigint() - start) / 1e9;

function command(file, args) {
  const start = process.hrtime.bigint();
  const result = spawnSync(file, args, { cwd: project, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${file} ${args.join(' ')} exited with ${result.status}\n${result.stdout}${result.stderr}`);
  return seconds(start);
}

/** From the start of `vite` to the line that says the server is ready. */
function devServer() {
  return new Promise((resolve, reject) => {
    const start = process.hrtime.bigint();
    const child = spawn(bin('vite'), ['--port', '4987', '--strictPort'], { cwd: project });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (/ready in/.test(output)) {
        const took = seconds(start);
        child.kill();
        resolve(took);
      }
    });
    child.on('exit', (code) => code && reject(new Error(`vite exited with ${code}\n${output}`)));
  });
}

const typecheck = ['-p', 'tsconfig.app.json', '--noEmit', '--pretty', 'false'];
const cases = {
  'dev server ready (vite)': devServer,
  'typecheck (tsrs)': () => command(process.execPath, [path.join(project, 'node_modules/tsrs/bin/tsrs'), ...typecheck]),
  'typecheck (tsc of typescript 6, same project)': () => command(process.execPath, [path.join(project, 'node_modules/typescript/bin/tsc'), ...typecheck]),
  'production build (vite build)': () => command(bin('vite'), ['build']),
};

console.log(`${cpus()[0].model.trim()}, ${cpus().length} cores, Node ${process.version}`);
for (const [name, run] of Object.entries(cases)) {
  const times = [];
  for (let index = 0; index < RUNS; index += 1) times.push(await run());
  console.log(`${name.padEnd(48)} ${median(times).toFixed(2)} s   (${Math.min(...times).toFixed(2)} to ${Math.max(...times).toFixed(2)})`);
}
