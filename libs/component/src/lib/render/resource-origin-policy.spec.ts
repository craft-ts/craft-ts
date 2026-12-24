// @vitest-environment jsdom
import { craftComponent } from '../component';
import { craftSignal, provideCraftSecurityPolicy } from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideCraftRootComponent } from '../craft-host-tokens';
import { hydrateCraft } from '../hydrate';
import { button, customElement, div, h, img } from '../hyperscript';
import { safeResourceUrl } from '../security';
import { renderCraft } from '../server-render';
import { renderCraftComponent } from '../testing';

const AVATAR = 'https://avatars.example.test/u/1.png';
const policy = (origins: readonly string[]) =>
  provideCraftSecurityPolicy({ dom: { allowedResourceOrigins: origins } });

describe('resource origins: the injected policy is the single source of truth', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('renders a remote image whose origin only the policy declares', async () => {
    const component = craftComponent('policyOnlyAvatar', () =>
      img({ alt: '', src: AVATAR }),
    );
    const { nativeElement, destroy } = await renderCraftComponent(component, {
      providers: [policy(['https://avatars.example.test'])],
    });

    expect(nativeElement.querySelector('img')?.getAttribute('src')).toBe(
      AVATAR,
    );
    destroy();
  });

  it('renders it through safeResourceUrl, which declares no origin itself', async () => {
    const component = craftComponent('helperAvatar', () =>
      img({ alt: '', src: safeResourceUrl(AVATAR) }),
    );
    const { nativeElement, destroy } = await renderCraftComponent(component, {
      providers: [policy(['https://avatars.example.test'])],
    });

    expect(nativeElement.querySelector('img')?.getAttribute('src')).toBe(
      AVATAR,
    );
    destroy();
  });

  it('renders the page without the refused image when the policy omits it', async () => {
    const component = craftComponent('blockedAvatar', () =>
      div([img({ alt: '', src: safeResourceUrl(AVATAR) }), 'neighbour']),
    );
    const { nativeElement, destroy } = await renderCraftComponent(component, {
      providers: [policy([])],
    });

    const image = nativeElement.querySelector('img')!;
    expect(image.hasAttribute('src')).toBe(false);
    expect(nativeElement.textContent).toContain('neighbour');
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toContain('https://avatars.example.test');
    expect(warn.mock.calls[0][0]).not.toContain('/u/1.png');
    destroy();
  });

  it('keeps the policy when a handler rebinds the resource', async () => {
    // The handler runs in one batch, so the binding re-runs once the handler's
    // injection context is gone.
    const source = craftSignal('');
    const component = craftComponent('rebindAvatar', () =>
      div([
        img({ alt: '', src: () => safeResourceUrl(source()) }),
        button({ type: 'button', click: () => source.set(AVATAR) }, 'show'),
      ]),
    );
    const { nativeElement, destroy } = await renderCraftComponent(component, {
      providers: [policy(['https://avatars.example.test'])],
    });

    nativeElement.querySelector('button')?.click();

    expect(nativeElement.querySelector('img')?.getAttribute('src')).toBe(
      AVATAR,
    );
    destroy();
  });

  it('takes no allowedOrigins option', () => {
    // @ts-expect-error the policy is the only place origins are declared
    safeResourceUrl(AVATAR, {
      allowedOrigins: ['https://avatars.example.test'],
    });
  });

  const REFUSED = 'https://refused.example.test/a.png';
  const ALLOWED = 'https://avatars.example.test/a.png';
  const allowAvatars = () => policy(['https://avatars.example.test']);

  // Tags and props come from tables here: their types would say nothing.
  const element = (tag: string, props: Record<string, unknown>) =>
    (tag.includes('-')
      ? customElement(tag, props)
      : h(tag as 'div', props as never)) as unknown as ReturnType<typeof img>;

  let components = 0;
  const render = (node: () => unknown) =>
    renderCraftComponent(
      craftComponent(`RefusedResource${++components}`, () =>
        div([node() as ReturnType<typeof img>]),
      ),
      { providers: [allowAvatars()] },
    );

  it.each([
    ['img', 'src'],
    ['img', 'srcset'],
    ['source', 'src'],
    ['source', 'srcset'],
    ['video', 'src'],
    ['video', 'poster'],
    ['audio', 'src'],
    ['track', 'src'],
    ['input', 'src'],
    ['div', 'background'],
  ])('removes a refused %s %s', async (tag, attribute) => {
    const { nativeElement, destroy } = await render(() =>
      element(tag, { [attribute]: REFUSED }),
    );

    const rendered = nativeElement.querySelector(`div > ${tag}`)!;
    expect(rendered.hasAttribute(attribute)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    destroy();
  });

  it.each([
    ['script', 'src'],
    ['iframe', 'src'],
    ['embed', 'src'],
    ['object', 'data'],
    ['x-player', 'src'],
    ['img', 'manifest'],
  ])('still throws for a refused %s %s', async (tag, attribute) => {
    await expect(
      render(() => element(tag, { [attribute]: REFUSED })),
    ).rejects.toThrow('CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED');
  });

  it.each([
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    '//evil.test/x.png',
  ])('still throws for %s on an image', async (url) => {
    await expect(render(() => element('img', { src: url }))).rejects.toThrow(
      'CRAFT_DOM_URL_BLOCKED',
    );
  });

  it('removes a whole srcset for one refused candidate', async () => {
    const { nativeElement, destroy } = await render(() =>
      element('img', {
        src: ALLOWED,
        srcset: `${ALLOWED} 1x, ${REFUSED} 2x`,
      }),
    );

    const image = nativeElement.querySelector('img')!;
    expect(image.hasAttribute('srcset')).toBe(false);
    expect(image.getAttribute('src')).toBe(ALLOWED);
    destroy();
  });

  // A refused origin must not hide a forbidden URL listed after it.
  it.each([
    ['srcset', { srcset: `${REFUSED} 1x, javascript:alert(1) 2x` }],
    ['srcset', { srcset: `${REFUSED} 1x, //evil.test/x.png 2x` }],
    [
      'style string',
      { style: `background: url(${REFUSED}), url(javascript:alert(1))` },
    ],
    [
      'style object',
      { style: { background: `url(${REFUSED}), url(//evil.test/x.png)` } },
    ],
  ])(
    'still throws for a forbidden URL after a refused one in a %s',
    async (_kind, props) => {
      await expect(render(() => element('img', props))).rejects.toThrow(
        'CRAFT_DOM_URL_BLOCKED',
      );
    },
  );

  it('follows an update from allowed to refused and back', async () => {
    const source = craftSignal(ALLOWED);
    const { nativeElement, destroy } = await render(() =>
      div([
        element('img', { src: () => source() }),
        button({ type: 'button', click: () => source.set(REFUSED) }, 'refuse'),
        button({ type: 'button', click: () => source.set(ALLOWED) }, 'allow'),
      ]),
    );
    const image = nativeElement.querySelector('img')!;
    const [refuse, allow] = nativeElement.querySelectorAll('button');

    expect(image.getAttribute('src')).toBe(ALLOWED);
    refuse.click();
    expect(image.hasAttribute('src')).toBe(false);
    allow.click();
    expect(image.getAttribute('src')).toBe(ALLOWED);
    destroy();
  });

  it('never writes a refused URL, even briefly', async () => {
    const write = vi.spyOn(Element.prototype, 'setAttribute');
    const { nativeElement, destroy } = await render(() =>
      div([
        element('img', { src: REFUSED, srcset: `${REFUSED} 2x` }),
        element('div', { style: `background-image: url(${REFUSED})` }),
        element('div', { style: { backgroundImage: `url(${REFUSED})` } }),
      ]),
    );

    expect(JSON.stringify(write.mock.calls)).not.toContain('refused.example');
    expect(nativeElement.innerHTML).not.toContain('refused.example');
    destroy();
  });

  it('drops the refused property of a style object and keeps the others', async () => {
    const { nativeElement, destroy } = await render(() =>
      element('p', {
        style: { color: 'red', backgroundImage: `url("${REFUSED}")` },
      }),
    );

    const paragraph = nativeElement.querySelector('p')!;
    expect(paragraph.style.color).toBe('red');
    expect(paragraph.style.backgroundImage).toBe('');
    destroy();
  });

  it('drops a style string that holds a refused url', async () => {
    const { nativeElement, destroy } = await render(() =>
      element('p', { style: `color: red; background: url(${REFUSED})` }),
    );

    expect(nativeElement.querySelector('p')!.hasAttribute('style')).toBe(false);
    destroy();
  });

  it('removes the former url when a style changes to a refused one', async () => {
    const url = craftSignal(ALLOWED);
    const { nativeElement, destroy } = await render(() =>
      div([
        element('p', {
          style: () => ({ backgroundImage: `url("${url()}")` }),
        }),
        element('span', { style: () => `background-image: url("${url()}")` }),
        button({ type: 'button', click: () => url.set(REFUSED) }, 'refuse'),
      ]),
    );
    const paragraph = nativeElement.querySelector('p')!;
    const span = nativeElement.querySelector('span')!;

    expect(paragraph.style.backgroundImage).toContain(ALLOWED);
    expect(span.getAttribute('style')).toContain(ALLOWED);
    nativeElement.querySelector('button')!.click();
    expect(paragraph.style.backgroundImage).toBe('');
    expect(span.hasAttribute('style')).toBe(false);
    destroy();
  });

  it('keeps the refused URL out of the server HTML and hydrates it cleanly', async () => {
    const App = craftComponent('RefusedResourceServer', () =>
      div([
        element('img', { alt: '', src: REFUSED }),
        element('p', { style: { backgroundImage: `url(${REFUSED})` } }),
        element('span', { style: `background: url(${REFUSED})` }),
        'neighbour',
      ]),
    );
    const config = {
      providers: [provideCraftRootComponent(App), allowAvatars()],
    };

    const rendered = await renderCraft({ config });

    expect(rendered.html).not.toContain('refused.example');
    expect(rendered.html).toContain('neighbour');
    document.body.innerHTML = rendered.html;
    const app = hydrateCraft({ config });
    expect(app.mismatches).toEqual([]);
    expect(document.body.innerHTML).not.toContain('refused.example');
    app.destroy();
  });

  it('warns once per origin and never cites more than the origin', async () => {
    const urls = Array.from(
      { length: 10 },
      (_, index) => `https://x.test/${index}.png?token=secret`,
    ).concat('https://y.test/a.png?token=secret');
    const { destroy } = await render(() =>
      div(urls.map((src) => element('img', { src })) as never),
    );

    expect(warn).toHaveBeenCalledTimes(2);
    const printed = JSON.stringify(warn.mock.calls);
    expect(printed).toContain('https://x.test');
    expect(printed).toContain('https://y.test');
    expect(printed).not.toContain('secret');
    destroy();
  });

  describe('under a subdomain pattern', () => {
    const covered = 'https://cdn.example.com/a.png';
    const renderUnderPattern = (node: () => unknown) =>
      renderCraftComponent(
        craftComponent(`PatternResource${++components}`, () =>
          div([node() as ReturnType<typeof img>]),
        ),
        { providers: [policy(['https://*.example.com'])] },
      );

    it('renders an image, a srcset and a style url', async () => {
      const { nativeElement, destroy } = await renderUnderPattern(() =>
        div([
          element('img', { src: covered, srcset: `${covered} 2x` }),
          element('p', { style: { backgroundImage: `url("${covered}")` } }),
          element('span', { style: `background-image: url(${covered})` }),
        ]),
      );

      const image = nativeElement.querySelector('img')!;
      expect(image.getAttribute('src')).toBe(covered);
      expect(image.getAttribute('srcset')).toBe(`${covered} 2x`);
      expect(nativeElement.querySelector('p')!.style.backgroundImage).toContain(
        covered,
      );
      expect(
        nativeElement.querySelector('span')!.getAttribute('style'),
      ).toContain(covered);
      expect(warn).not.toHaveBeenCalled();
      destroy();
    });

    it.each(['iframe', 'script'])('still throws for a %s', async (tag) => {
      await expect(
        renderUnderPattern(() => element(tag, { src: covered })),
      ).rejects.toThrow('CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED');
    });
  });
});
