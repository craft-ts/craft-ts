// @vitest-environment jsdom
/**
 * A boolean writes `data-x=""` or removes it, while a state axis opens on
 * `[data-x='true']`: in development, the renderer says so.
 */
import { craftSignal as signal } from '@craft-ts/core';
import {
  color,
  craftStyles,
  defineStateAxis,
  palette,
  when,
} from '@craft-ts/style';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, div } from '../index';
import { renderCraftComponent } from './testing';

const open = defineStateAxis('booleanOpen', ['true']);
const shut = defineStateAxis('booleanShut', ['false']);
const tone = defineStateAxis('booleanTone', ['danger']);
const prod = defineStateAxis('booleanProd', ['true']);

craftStyles('booleanState', {
  root: [
    when(open.true, [color(palette.text.strong)]),
    when(shut.false, [color(palette.text.strong)]),
    when(tone.danger, [color(palette.text.strong)]),
    when(prod.true, [color(palette.text.strong)]),
  ],
});

let hosts = 0;

async function mount(attributes: Readonly<Record<string, unknown>>) {
  const root = craftComponent(`booleanHost${(hosts += 1)}`, () =>
    div({ 'data-testid': 'host', ...attributes }, 'x'),
  );
  const mounted = await renderCraftComponent(root);
  await mounted.flush();
  const host = mounted.nativeElement.querySelector('[data-testid="host"]');
  return { ...mounted, host };
}

describe('a boolean bound to the attribute of a state axis', () => {
  const warn = vi.spyOn(console, 'warn');

  beforeEach(() => {
    warn.mockReset().mockImplementation(() => undefined);
    document.body.replaceChildren();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('writes what it wrote before, and warns once per attribute', async () => {
    const flag = signal(true);
    const first = await mount({ 'data-booleanOpen': () => flag() });
    const second = await mount({ 'data-booleanOpen': true });

    expect(first.host?.getAttribute('data-booleanOpen')).toBe('');
    expect(second.host?.getAttribute('data-booleanOpen')).toBe('');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe(
      `[craft style] "data-booleanOpen" is bound to true, which writes data-booleanOpen="". A style axis expects data-booleanOpen="true", so its rules never apply. Bind 'true' or undefined instead.`,
    );
  });

  it('warns for false when the axis expects it, and removes as before', async () => {
    const mounted = await mount({ attrs: { 'data-booleanShut': false } });

    expect(mounted.host?.hasAttribute('data-booleanShut')).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe(
      `[craft style] "data-booleanShut" is bound to false, which removes the attribute. A style axis expects data-booleanShut="false", so its rules never apply. Bind 'false' or undefined instead.`,
    );
  });

  it('says nothing when no axis expects that boolean', async () => {
    await mount({
      'data-booleanOpen': false,
      'data-booleanTone': true,
      'data-unknown': true,
      'aria-busy': true,
    });
    await mount({ 'data-booleanShut': 'false' });

    expect(warn).not.toHaveBeenCalled();
  });

  it('says nothing in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    await mount({ 'data-booleanProd': true });

    expect(warn).not.toHaveBeenCalled();
  });
});
