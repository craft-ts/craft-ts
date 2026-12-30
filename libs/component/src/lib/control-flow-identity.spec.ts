// @vitest-environment jsdom
/**
 * What a branch, a handler or a row keeps when it renders again: the instance
 * whose inputs still fit, and the content it projected.
 */
import {
  craftExpose,
  craftMethod,
  craftService,
  craftSignal,
  state,
  withProviders,
} from '@craft-ts/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  button,
  content,
  craftComponent,
  div,
  forNode,
  hydrateCraft,
  ifNode,
  input,
  matchNode,
  provideCraftRootComponent,
  renderCraft,
  renderContent,
  span,
  type ContentSlot,
  type CraftComponent,
  type Input,
} from '../index';
import { renderCraftComponent } from './testing';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

let names = 0;
const reader = <T>(value: T) =>
  function* () {
    return value;
  };

const Tag = craftComponent(
  'IdentityTag',
  (inputs: { readonly label: Input<string>; readonly tone?: Input<string> }) =>
    span({ 'data-tone': inputs.tone }, inputs.label),
);

let mounts = 0;
const Editor = craftComponent('IdentityEditor', () => {
  mounts++;
  return input('text', { type: 'text' });
});
const Drawer = craftComponent(
  'IdentityDrawer',
  (inputs: { readonly body: ContentSlot }) => div([renderContent(inputs.body)]),
);

async function mount(template: () => unknown) {
  const view = await renderCraftComponent(
    craftComponent(`identityHost${++names}`, template as never),
  );
  const host = view.nativeElement;
  return {
    ...view,
    host,
    click: async () => {
      host.querySelector('button')!.click();
      await view.flush();
    },
  };
}

beforeEach(() => {
  mounts = 0;
});

describe('an input that appears on a later render', () => {
  const tagOf = (host: Element) => {
    const tag = host.querySelector('span')!;
    return [tag.textContent, tag.getAttribute('data-tone')];
  };

  it('reaches the component of the other ifNode branch', async () => {
    const view = await mount(function* () {
      const first = yield* state('first', true, function* ({ set }) {
        yield* craftMethod('leave', () => set(false));
      });
      return div([
        ifNode(
          first,
          () => Tag({ label: reader('A') }),
          () => Tag({ label: reader('B'), tone: reader('red') }),
        ),
        button('go', { click: first.leave }, 'go'),
      ]);
    } as never);
    await view.click();
    expect(tagOf(view.host)).toEqual(['B', 'red']);
    view.destroy();
  });

  it('reaches the component of another matchNode handler', async () => {
    const view = await mount(function* () {
      const failure = yield* state(
        'failure',
        { code: 'a' },
        function* ({ set }) {
          yield* craftMethod('leave', () => set({ code: 'b' }));
        },
      );
      return div([
        matchNode.exhaustive(failure, 'code', {
          a: () => Tag({ label: reader('A') }),
          b: () => Tag({ label: reader('B'), tone: reader('red') }),
        }),
        button('go', { click: failure.leave }, 'go'),
      ]);
    } as never);
    await view.click();
    expect(tagOf(view.host)).toEqual(['B', 'red']);
    view.destroy();
  });

  it('reaches the component of a row rendered again', async () => {
    const tone = craftSignal<string | undefined>(undefined);
    const view = await mount(() =>
      div([
        forNode(craftSignal(['a']), { track: (row) => row }, () => {
          const painted = tone();
          return painted
            ? Tag({ label: reader('B'), tone: reader(painted) })
            : Tag({ label: reader('A') });
        }),
      ]),
    );
    tone.set('red');
    await view.flush();
    expect(tagOf(view.host)).toEqual(['B', 'red']);
    view.destroy();
  });

  it('keeps the instance when no new input gets a value', async () => {
    const view = await mount(function* () {
      const first = yield* state('first', true, function* ({ set }) {
        yield* craftMethod('leave', () => set(false));
      });
      return div([
        ifNode(
          first,
          () => Tag({ label: reader('A') }),
          () => Tag({ label: reader('B'), tone: undefined }),
        ),
        button('go', { click: first.leave }, 'go'),
      ]);
    } as never);
    const before = view.host.querySelector('span');
    await view.click();
    expect(view.host.querySelector('span')).toBe(before);
    expect(before!.textContent).toBe('B');
    view.destroy();
  });
});

describe('an input nobody asked for', () => {
  it('is added to the instance, which can then read it', async () => {
    const extra = craftSignal<string | undefined>(undefined);
    let asked: (() => unknown) | undefined;
    const Child = craftComponent(
      'IdentityLate',
      (inputs: { readonly extra?: Input<string> }) => {
        asked = () => inputs.extra;
        return input('text', { type: 'text' });
      },
    );
    const view = await mount(() => div([Child({ extra: extra() as never })]));
    const before = view.host.querySelector('input');
    extra.set('now');
    await view.flush();
    expect(view.host.querySelector('input')).toBe(before);
    expect(asked!()).toBeDefined();
    view.destroy();
  });
});

describe('content projected from a row or a handler', () => {
  const rowsTemplate = function* () {
    const rows = yield* state(
      'rows',
      [{ key: 'a', depth: 0 }],
      function* ({ set }) {
        yield* craftMethod('push', () => set([{ key: 'a', depth: 1 }]));
      },
    );
    return div([
      forNode(rows, { track: (row) => row.key }, () =>
        Drawer({ body: content(() => Editor({})) }),
      ),
      button('go', { click: rows.push }, 'go'),
    ]);
  };

  const typeThenUpdate = async (host: Element, settle: () => Promise<void>) => {
    const editor = host.querySelector('input')!;
    editor.value = 'typed';
    host.querySelector('button')!.click();
    await settle();
    expect(host.querySelector('input')).toBe(editor);
    expect(editor.value).toBe('typed');
  };

  it('survives a new item under the same forNode key', async () => {
    const view = await mount(rowsTemplate as never);
    await typeThenUpdate(view.host, () => view.flush());
    expect(mounts).toBe(1);
    view.destroy();
  });

  it('survives the first update after hydration', async () => {
    const App = craftComponent(
      `identityHydrate${++names}`,
      rowsTemplate as never,
    ) as CraftComponent<any>;
    const config = uncheckedAppConfig({
      providers: [provideCraftRootComponent(App)],
    });
    const { html } = await renderCraft({ config });
    const host = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector('craft-root') as HTMLElement;
    document.body.append(document.adoptNode(host));
    const app = hydrateCraft({ config, host });
    expect(app.mismatches).toEqual([]);
    await typeThenUpdate(host, async () => {
      await Promise.resolve();
    });
    host.remove();
  });

  it.each([
    ['a component unit', () => Drawer({ body: Editor({}) as never })],
    ['content()', () => Drawer({ body: content(() => Editor({})) })],
  ])(
    'survives a matchNode handler running again with %s',
    async (_name, handler) => {
      const view = await mount(function* () {
        const failure = yield* state(
          'failure',
          { code: 'a', n: 0 },
          function* ({ set }) {
            yield* craftMethod('again', () => set({ code: 'a', n: 1 }));
          },
        );
        return div([
          matchNode.exhaustive(failure, 'code', { a: handler }),
          button('go', { click: failure.again }, 'go'),
        ]);
      } as never);
      await typeThenUpdate(view.host, () => view.flush());
      expect(mounts).toBe(1);
      view.destroy();
    },
  );

  it('resolves the services of content declared in a handler where it is declared', async () => {
    const { Owner, provideOwner } = craftService(
      { name: 'Owner', providedIn: 'toProvide' },
      function* (inputs: { readonly $provided: { readonly who: string } }) {
        yield* craftExpose('who', inputs.$provided.who);
      },
    );
    const Name = craftComponent('IdentityName', function* () {
      const owner = yield* Owner();
      return span(String(owner.who));
    });
    const Shell = craftComponent(
      'IdentityShell',
      (inputs: { readonly body: ContentSlot }) =>
        div([renderContent(inputs.body)]),
    ).pipe(withProviders(() => [provideOwner({ who: 'shell' })]));
    const App = craftComponent('IdentityServices', function* () {
      return div([
        matchNode.exhaustive(
          function* () {
            return { code: 'a' as const };
          },
          'code',
          { a: () => Shell({ body: content(() => Name({})) }) },
        ),
      ]);
    }).pipe(withProviders(() => [provideOwner({ who: 'app' })]));
    const view = await renderCraftComponent(App as never);
    await view.flush();
    expect(view.nativeElement.textContent).toBe('app');
    view.destroy();
  });
});
