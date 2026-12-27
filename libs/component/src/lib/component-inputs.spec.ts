// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { craftComponent, div, span, type Input } from '../index';
import { renderCraftComponent } from './testing';

describe('an input given as undefined', () => {
  it('stays absent when a parent forwards it', async () => {
    const Child = craftComponent(
      'absentInputChild',
      (inputs: { readonly leading?: Input<string> }) =>
        span(inputs.leading === undefined ? 'absent' : 'given'),
    );
    const Parent = craftComponent(
      'absentInputParent',
      (inputs: { readonly leading?: Input<string> }) =>
        div([Child({ leading: inputs.leading })]),
    );
    const root = craftComponent('absentInputRoot', () =>
      div([Child({}), Child({ leading: undefined }), Parent({})]),
    );
    const { nativeElement, destroy } = await renderCraftComponent(root);
    expect(nativeElement.textContent).toBe('absentabsentabsent');
    destroy();
  });

  it('keeps null as a given value', async () => {
    const Child = craftComponent(
      'nullInputChild',
      (inputs: { readonly leading?: Input<string | null> }) =>
        span(inputs.leading === undefined ? 'absent' : 'given'),
    );
    const root = craftComponent('nullInputRoot', () =>
      div([Child({ leading: null as never })]),
    );
    const { nativeElement, destroy } = await renderCraftComponent(root);
    expect(nativeElement.textContent).toBe('given');
    destroy();
  });
});
