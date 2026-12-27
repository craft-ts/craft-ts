// Renders a film of the documentation's front page, frame by frame, in headless Chromium,
// then assembles it with ffmpeg. There are two films of the same story:
//
//   speedrun.html   the story as a game, with the measured times of the toolchain (the default)
//   index.html      the story as a guided tour: a chat, an editor, captions (--film=tour)
//
//   node tools/home-film/render.mjs stills 5,14,26       -> out/stills/*.png, to check a moment
//   node tools/home-film/render.mjs video                -> out/speedrun.mp4 and out/speedrun-poster.jpg
//   node tools/home-film/render.mjs video --publish      -> and copies both to apps/docs/public/assets,
//                                                           as home-film.mp4 and home-film-poster.jpg
//
//   --film=tour   the other film
//   --lang=fr     the French film (files end in .fr)
//   --workers=4   pages that render at the same time
//   --poster=12   the second the poster is taken at
//
// To watch a film without rendering it, open its page in a browser: it plays there.
// CHROMIUM_PATH names the browser to launch when Playwright's own is not installed.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'out');
const published = path.join(here, '../../apps/docs/public/assets');
const FPS = 30;

const [mode, ...rest] = process.argv.slice(2);
const option = (name, fallback) =>
  rest.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const flag = (name) => rest.includes(`--${name}`);
const FILMS = {
  speedrun: { page: 'speedrun.html', poster: 12 },
  tour: { page: 'index.html', poster: 14 },
};
const name = option('film', 'speedrun');
const film = FILMS[name];
if (!film) throw new Error(`--film is "${name}": use ${Object.keys(FILMS).join(' or ')}.`);
const lang = option('lang', 'en');
const suffix = lang === 'en' ? '' : `.${lang}`;
const url = `${pathToFileURL(path.join(here, film.page)).href}?capture=1&lang=${lang}`;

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

const shoot = async (page, seconds, file, type = 'png') => {
  await page.evaluate((t) => window.__render(t), seconds);
  await page.screenshot({ path: file, type, ...(type === 'jpeg' ? { quality: 88 } : {}) });
};

const ffmpeg = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });

if (mode === 'stills') {
  const directory = path.join(out, 'stills');
  mkdirSync(directory, { recursive: true });
  const page = await openPage();
  for (const seconds of rest[0].split(',').map(Number)) {
    await shoot(page, seconds, path.join(directory, `${name}-${seconds.toFixed(1).padStart(5, '0')}${suffix}.png`));
  }
  console.log('stills ->', directory);
} else if (mode === 'video') {
  const workers = Number(option('workers', 4));
  const frames = path.join(out, 'frames');
  if (existsSync(frames)) rmSync(frames, { recursive: true });
  mkdirSync(frames, { recursive: true });

  const first = await openPage();
  const duration = await first.evaluate(() => window.DURATION);
  const total = Math.round(duration * FPS);
  console.log(`${duration} s -> ${total} frames, ${workers} workers`);
  // The poster has no caption: the player draws its controls over the foot of the frame.
  const poster = path.join(out, `${name}-poster${suffix}.jpg`);
  await first.addStyleTag({ content: '#caps,#bar .tip{display:none}' });
  await shoot(first, Number(option('poster', film.poster)), poster, 'jpeg');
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

  const input = ['-framerate', String(FPS), '-i', path.join(frames, 'f%05d.png')];
  const mp4 = path.join(out, `${name}${suffix}.mp4`);
  // H.264 plays in every browser, and flat colours compress well: VP9 came out heavier here.
  ffmpeg([...input, '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-tune', 'animation', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
  rmSync(frames, { recursive: true });
  console.log('video ->', mp4, poster);

  if (flag('publish')) {
    copyFileSync(mp4, path.join(published, `home-film${suffix}.mp4`));
    copyFileSync(poster, path.join(published, `home-film-poster${suffix}.jpg`));
    console.log('published ->', published);
  }
} else {
  console.error('Usage: node tools/home-film/render.mjs stills <seconds,…> | video [--publish] [--film=tour] [--lang=fr]');
  process.exitCode = 1;
}
await browser.close();
