// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** jsdom has no Trusted Types: this records what a browser would be asked. */
const createPolicy = vi.fn((name: string) => ({
  createHTML: (value: string) => ({ toString: () => value, name }),
  createScriptURL: (value: string) => ({ toString: () => value, name }),
}));

beforeEach(() => {
  vi.resetModules();
  createPolicy.mockClear();
  vi.stubGlobal('trustedTypes', { createPolicy });
});
afterEach(() => vi.unstubAllGlobals());

let count = 0;
async function render(tag: string, props: (lib: Lib) => object) {
  // Loaded again for each test, with the policies it holds: all of them.
  const { provideCraftSecurityPolicy } = await import('@craft-ts/core');
  const lib = await import('../src/lib/security');
  const { craftComponent } = await import('../src/lib/component');
  const { h } = await import('../src/lib/hyperscript');
  const { renderCraftComponent } = await import('../src/lib/testing');
  const component = craftComponent(`Trusted${++count}`, () =>
    h(tag as 'div', props(lib), []),
  );
  return renderCraftComponent(component, {
    providers: [
      provideCraftSecurityPolicy({
        dom: {
          allowUnsafeHtml: true,
          allowedResourceOrigins: ['https://cdn.test'],
        },
      }),
    ],
  });
}
type Lib = typeof import('../src/lib/security');

describe('Trusted Types — angular trusted_types_policies, react trustedTypes', () => {
  it('asks for no policy when a page writes no HTML', async () => {
    await render('div', () => ({ title: 'x' }));

    expect(createPolicy).not.toHaveBeenCalled();
  });

  it.each([
    ['craft-ts', 'sanitizedHtml'],
    ['craft-ts#unsafe', 'unsafeHtml'],
  ] as const)('writes through %s for %s', async (policy, helper) => {
    const { nativeElement } = await render('div', (lib) => ({
      innerHTML: lib[helper]('<b>ok</b>'),
    }));

    expect(createPolicy.mock.calls.map(([name]) => name)).toEqual([policy]);
    expect(nativeElement.innerHTML).toContain('<b>ok</b>');
  });

  it('leaves the decision to the browser when the policy is refused', async () => {
    createPolicy.mockImplementationOnce(() => {
      throw new TypeError('Policy "craft-ts" disallowed.');
    });
    const { nativeElement } = await render('div', (lib) => ({
      innerHTML: lib.sanitizedHtml('<b>ok</b>'),
    }));

    expect(nativeElement.innerHTML).toContain('<b>ok</b>');
  });

  it.each(['src', 'href', 'xlink:href'])(
    'checks the origin of a script before it trusts its %s',
    async (name) => {
      await expect(
        render('script', () => ({ [name]: 'https://evil.test/a.js' })),
      ).rejects.toThrow('CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED');
      expect(createPolicy).not.toHaveBeenCalled();

      await render('script', () => ({ [name]: 'https://cdn.test/a.js' }));
      expect(createPolicy.mock.calls.map(([policy]) => policy)).toEqual([
        'craft-ts',
      ]);
    },
  );
});
