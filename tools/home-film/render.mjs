// Renders the film of the documentation's front page: its picture frame by frame, in headless
// Chromium, its sound with sound.mjs, and both together with ffmpeg.
//
//   node tools/home-film/render.mjs stills 5,14,26          -> out/stills/*.png, to check a moment
//   node tools/home-film/render.mjs stills check+2,error+1  -> a moment of a shot, by its name in CUT
//   node tools/home-film/render.mjs stills all              -> every shot, two thirds of the way through
//   node tools/home-film/render.mjs sound                   -> out/home-film.wav, and how loud it is
//   node tools/home-film/render.mjs video                   -> out/home-film.mp4 and out/home-film-poster.jpg
//   node tools/home-film/render.mjs video --publish         -> and copies both to apps/docs/public/assets
//
//   --lang=fr          the French film (files end in .fr)
//   --workers=4        pages that render at the same time
//   --poster=error+3   the moment the poster is taken at
//   --silent           a video with no sound
//
// To watch the picture without rendering it, open index.html in a browser: it plays there.
// CHROMIUM_PATH names the browser to launch when Playwright's own is not installed.
import { chromium } from 'playwright-core';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { renderSound, writeWav } from './sound.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'out');
const published = path.join(here, '../../apps/docs/public/assets');
const FPS = 30;
/** How loud the film is, as streaming services measure it, and the peak it never passes. */
const LOUDNESS = -16;
const CEILING = 0.89;

const [mode, ...rest] = process.argv.slice(2);
const option = (name, fallback) =>
  rest.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const flag = (name) => rest.includes(`--${name}`);
const lang = option('lang', 'en');
const suffix = lang === 'en' ? '' : `.${lang}`;
const url = `${pathToFileURL(path.join(here, 'index.html')).href}?capture=1&lang=${lang}`;

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});

async function openPage() {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  await page.goto(url);
  await page.evaluate(() => window.__ready);
  return page;
}

/** `14.5`, or `error+2`: two seconds into the shot the film calls `error`. */
const moment = (page, text) =>
  page.evaluate((written) => {
    const [, shot, offset] = /^([a-z][a-z0-9]*)(?:\+([\d.]+))?$/.exec(written) ?? [];
    return shot ? window.__at(shot) + Number(offset ?? 0) : Number(written);
  }, text);

const shoot = async (page, seconds, file, type = 'png') => {
  await page.evaluate((t) => window.__render(t), seconds);
  await page.screenshot({ path: file, type, ...(type === 'jpeg' ? { quality: 88 } : {}) });
};

const ffmpeg = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });

/** Plays the sound the page describes into a file, and says by how much to raise it. */
async function sound(page) {
  const wav = path.join(out, `home-film${suffix}.wav`);
  const { left, right } = renderSound(await page.evaluate(() => window.__sound));
  writeWav(wav, left, right);
  // ffmpeg measures the loudness of the whole film (EBU R 128) and prints it on its last lines.
  const report = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const summary = report.slice(report.lastIndexOf('Summary:'));
  const measured = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]);
  const gain = Number.isFinite(measured) ? LOUDNESS - measured : 0;
  console.log(`sound -> ${wav}: ${measured} LUFS, peak ${peak} dBFS, raised by ${gain.toFixed(1)} dB to reach ${LOUDNESS} LUFS`);
  return { wav, filter: `volume=${gain.toFixed(2)}dB,alimiter=limit=${CEILING}:level=disabled` };
}

mkdirSync(out, { recursive: true });
if (mode === 'stills') {
  const directory = path.join(out, 'stills');
  mkdirSync(directory, { recursive: true });
  const page = await openPage();
  const wanted = rest[0] === 'all'
    ? await page.evaluate(() => window.__shots.map(([name, from, length]) => [name, from + length * 0.66]))
    : await Promise.all(rest[0].split(',').map(async (text) => [text.replace('+', '-'), await moment(page, text)]));
  for (const [name, seconds] of wanted) {
    await shoot(page, seconds, path.join(directory, `${seconds.toFixed(1).padStart(5, '0')}-${name}${suffix}.png`));
  }
  console.log('stills ->', directory);
} else if (mode === 'sound') {
  await sound(await openPage());
} else if (mode === 'video') {
  const workers = Number(option('workers', 4));
  const frames = path.join(out, 'frames');
  if (existsSync(frames)) rmSync(frames, { recursive: true });
  mkdirSync(frames, { recursive: true });

  const first = await openPage();
  const duration = await first.evaluate(() => window.DURATION);
  const total = Math.round(duration * FPS);
  console.log(`${duration.toFixed(1)} s -> ${total} frames, ${workers} workers`);
  const track = flag('silent') ? null : await sound(first);
  const poster = path.join(out, `home-film-poster${suffix}.jpg`);
  await shoot(first, await moment(first, option('poster', 'error+3')), poster, 'jpeg');
  await first.close();

  await Promise.all(
    Array.from({ length: workers }, async (_, worker) => {
      const page = await openPage();
      for (let index = worker; index < total; index += workers) {
        await shoot(page, index / FPS, path.join(frames, `f${String(index).padStart(5, '0')}.png`));
        if (index % 300 === worker) console.log(`  frame ${index}/${total}`);
      }
    }),
  );

  const mp4 = path.join(out, `home-film${suffix}.mp4`);
  // H.264 and AAC play in every browser, and flat colours compress well: VP9 came out heavier here.
  ffmpeg([
    '-framerate', String(FPS), '-i', path.join(frames, 'f%05d.png'),
    ...(track ? ['-i', track.wav, '-af', track.filter, '-c:a', 'aac', '-b:a', '160k', '-shortest'] : []),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-tune', 'animation', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4,
  ]);
  rmSync(frames, { recursive: true });
  console.log('video ->', mp4, poster);

  if (flag('publish')) {
    for (const file of [mp4, poster]) copyFileSync(file, path.join(published, path.basename(file)));
    console.log('published ->', published);
  }
} else {
  console.error('Usage: node tools/home-film/render.mjs stills <moments|all> | sound | video [--publish] [--lang=fr] [--silent]');
  process.exitCode = 1;
}
await browser.close();
