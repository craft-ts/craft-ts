// @vitest-environment jsdom
import { craftExpose, craftService, state } from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { craftComponent, div, span, type Input } from '../index';
import { withProviders } from '@craft-ts/core';
import { renderCraftComponent } from './testing';

const Badge = craftComponent(
  'PlainBadge',
  ({
    size,
    count,
    label,
  }: {
    size: Input<'sm' | 'md'>;
    count?: Input<number>;
    label: Input<string>;
  }) =>
    div([
      span('size', {}, size),
      span('count', {}, function* () {
        return count ? yield* count() : 'none';
      }),
      span('label', {}, label),
      span('read', {}, function* () {
        return `/${yield* label()}`;
      }),
    ]),
);

async function textOf(component: unknown) {
  const view = await renderCraftComponent(component as never);
  await view.flush();
  return view.nativeElement.textContent;
}

describe('a component input given as a plain value', () => {
  it('reads like a constant reader', async () => {
    const host = craftComponent('PlainHost', () =>
      div([Badge({ size: 'sm', count: 0, label: 'a' })]),
    );

    expect(await textOf(host)).toBe('sm0a/a');
  });

  it('takes a translated text as span does', async () => {
    const { PlainTexts, providePlainTexts } = craftService(
      { name: 'plainTexts', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose(
          'translate',
          (key: string) =>
            function* () {
              return `text:${key}`;
            },
        );
      },
    );
    const host = craftComponent('TranslatedHost', () =>
      div([Badge({ size: 'md', label: PlainTexts.translate('k') })]),
    ).pipe(withProviders(() => [providePlainTexts()]));

    expect(await textOf(host)).toBe('mdnonetext:k/text:k');
  });
});

// Type-only: nothing here runs.
export const refused = () => {
  // @ts-expect-error not one of the sizes
  Badge({ size: 'xl', label: 'a' });
  // @ts-expect-error a number is not a text
  Badge({ size: 'sm', label: 1 });
  const Panel = craftComponent(
    'PlainPanel',
    ({ items }: { items: Input<string[]> }) =>
      span('n', {}, function* () {
        return (yield* items()).length;
      }),
  );
  // @ts-expect-error an object or a list is still given as a reader
  Panel({ items: ['a'] });
  const inputs = state('inputs', { size: 'sm' as const, label: 'a' });
  // @ts-expect-error a whole inputs object would hide which input changes
  Badge(inputs);
};
