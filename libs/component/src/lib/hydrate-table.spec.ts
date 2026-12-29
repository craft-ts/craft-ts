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
  table,
  tbody,
  td,
  tr,
  type CraftComponent,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

let names = 0;

/** Hydrates the server HTML as the parser read it. */
async function hydrated(template: () => unknown) {
  const App = craftComponent(
    `HydrateTable${++names}`,
    template as never,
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
  return { host, app };
}

const row = (value: () => unknown) => tr([td(value as never)]);
const rows = (data: ReturnType<typeof craftSignal<readonly number[]>>) =>
  forNode(data, { track: (value) => value }, (value) =>
    row(function* () {
      return String(yield* value());
    }),
  );
const cells = (host: Element) =>
  [...host.querySelectorAll('td')].map((cell) => cell.textContent);

describe('hydrating rows written directly in a table', () => {
  beforeEach(() => document.body.replaceChildren());

  it.each([
    ['an addition at the end', [1, 2, 3]],
    ['an insertion', [1, 9, 2]],
    ['an addition at the start', [0, 1, 2]],
    ['a swap', [2, 1]],
  ])('keeps the order after %s', async (_name, next) => {
    const data = craftSignal<readonly number[]>([1, 2]);
    const { host, app } = await hydrated(() => table([rows(data)]));
    expect(app.mismatches).toEqual([]);
    data.set(next);
    await Promise.resolve();
    expect(cells(host)).toEqual(next.map(String));
    // The tree the client render builds: no section the template lacks.
    expect(host.querySelector('tbody')).toBeNull();
  });

  it('keeps a `tbody` the template wrote', async () => {
    const data = craftSignal<readonly number[]>([1, 2]);
    const { host } = await hydrated(() => table([tbody([rows(data)])]));
    data.set([2, 0, 1]);
    await Promise.resolve();
    expect(host.querySelectorAll('tbody')).toHaveLength(1);
    expect(cells(host)).toEqual(['2', '0', '1']);
  });

  it('gives back a `col` written directly in a table', async () => {
    const { host, app } = await hydrated(() =>
      div([
        table([
          (h as (...args: unknown[]) => never)('col', { span: 2 }),
          tr([td('a')]),
        ]),
      ]),
    );
    expect(app.mismatches).toEqual([]);
    expect(
      [...host.querySelector('table')!.children].map(
        (child) => child.localName,
      ),
    ).toEqual(['col', 'tr']);
  });
});
