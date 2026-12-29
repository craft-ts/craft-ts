// @vitest-environment jsdom
import { craftSignal } from '@craft-ts/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  craftComponent,
  div,
  forNode,
  h,
  hydrateCraft,
  provideCraftRootComponent,
  renderCraft,
  textarea,
} from '../index';

let names = 0;

/** A new state for each side, as a server and a browser have their own. */
function screen(initial: string) {
  const text = craftSignal(initial);
  const more = craftSignal<readonly string[]>([' & more']);
  const Screen = craftComponent(`TextElements${++names}`, function* () {
    return div([
      textarea({ id: 'area' }, () => text()),
      textarea({ id: 'mixed' }, [
        'a > ',
        () => text(),
        forNode(more, { track: (part) => part }, (part) =>
          div(function* () {
            return yield* part();
          }),
        ),
      ]),
      h('style', { id: 'css' }, ['.a > .b { content: "', () => text(), '" }']),
      h('title', { id: 'name' }, ['page ', () => text()]),
    ]);
  });
  const config = {
    providers: [provideCraftRootComponent(Screen)] as const,
  };
  return { config, text, more };
}

async function serve(rendered: ReturnType<typeof renderCraft>) {
  const { html } = await rendered;
  const page = new DOMParser().parseFromString(html, 'text/html');
  // The parsed nodes, not their serialization, which would drop a line break.
  document.body.replaceChildren(...page.body.childNodes);
  return html;
}

const contents = () =>
  ['#area', '#mixed', '#css', '#name'].map(
    (selector) => document.querySelector(selector)!.textContent,
  );

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('elements whose content the parser reads as text', () => {
  beforeEach(() => document.body.replaceChildren());

  it('writes their text without comments, and raw text unescaped', async () => {
    await serve(renderCraft({ config: screen('x').config }));

    expect(contents()).toEqual([
      'x',
      'a > x & more',
      '.a > .b { content: "x" }',
      'page x',
    ]);
    expect(document.querySelector('#css')!.innerHTML).not.toContain('&gt;');
  });

  it('keeps the first line break of a textarea', async () => {
    await serve(renderCraft({ config: screen('\nsecond').config }));

    expect(document.querySelector('#area')!.textContent).toBe('\nsecond');
  });

  it('hydrates without a mismatch and keeps the text reactive', async () => {
    const { config, text, more } = screen('server');
    await serve(renderCraft({ config }));

    const app = hydrateCraft({ config });
    await app.ready;
    expect(app.mismatches).toEqual([]);
    expect(contents()).toEqual([
      'server',
      'a > server & more',
      '.a > .b { content: "server" }',
      'page server',
    ]);

    text.set('client');
    more.set([]);
    await settle();
    expect(contents()).toEqual([
      'client',
      'a > client',
      '.a > .b { content: "client" }',
      'page client',
    ]);
    expect((document.querySelector('#area') as HTMLTextAreaElement).value).toBe(
      'client',
    );
    app.destroy();
  });

  it('keeps what was typed in a textarea before hydration', async () => {
    const { config } = screen('server');
    await serve(renderCraft({ config }));
    const area = document.querySelector('#area') as HTMLTextAreaElement;
    area.value = 'typed';

    const app = hydrateCraft({ config });
    await app.ready;

    expect(area.isConnected).toBe(true);
    expect(area.value).toBe('typed');
    app.destroy();
  });

  it.each(['textarea', 'title'])(
    'never lets the text of a %s close it',
    async (tag) => {
      const attack = `</${tag.toUpperCase()} ><img id="out">`;
      const Screen = craftComponent(`Escape${++names}`, function* () {
        return div([h(tag as 'textarea', { id: 'holder' }, attack)]);
      });
      await serve(
        renderCraft({
          config: { providers: [provideCraftRootComponent(Screen)] as const },
        }),
      );

      expect(document.querySelector('#out')).toBeNull();
      expect(document.querySelector('#holder')!.textContent).toBe(attack);
    },
  );

  it.each([
    ['style', ['</style><img id="out">'], '<\\/style><img id="out">'],
    // Cut across two texts: the whole content is checked, not each part.
    ['style', ['</sty', 'LE/><img id="out">'], '<\\/styLE/><img id="out">'],
    ['script', ['"</script><img id=out>"'], '"\\u003C/script><img id=out>"'],
    [
      'script',
      ['"<!--<scr', 'ipt></scr', 'ipt>"'],
      '"\\u003C!--<script>\\u003C/script>"',
    ],
  ])(
    'never lets the text of a %s close it (%j)',
    async (tag, parts, written) => {
      const Screen = craftComponent(`Raw${++names}`, function* () {
        return div([
          h(tag as 'div', { id: 'holder' }, parts),
          h('p', { id: 'after' }, 'after'),
        ]);
      });
      await serve(
        renderCraft({
          config: { providers: [provideCraftRootComponent(Screen)] as const },
        }),
      );

      expect(document.querySelector('#out')).toBeNull();
      expect(document.querySelector('#after')!.textContent).toBe('after');
      expect(document.querySelector('#holder')!.textContent).toBe(written);
    },
  );
});
