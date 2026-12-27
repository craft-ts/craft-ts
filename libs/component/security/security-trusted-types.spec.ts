// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

/** jsdom has no Trusted Types: this records what a browser would be asked. */
const createPolicy = vi.fn((name: string) => ({
  createHTML: (value: string) => ({ toString: () => value, name }),
  createScriptURL: (value: string) => ({ toString: () => value, name }),
}));

// The first load compiles the package: not on the time of the first test.
beforeAll(() => import('./trusted-types.fixture'), 60_000);
beforeEach(() => {
  vi.resetModules();
  createPolicy.mockClear();
  vi.stubGlobal('trustedTypes', { createPolicy });
});
afterEach(() => vi.unstubAllGlobals());

let count = 0;
async function render(
  tag: string,
  props: Parameters<Fixture['renderElement']>[2],
) {
  // Loaded again for each test, with the policies its modules hold.
  const { renderElement } = await import('./trusted-types.fixture');
  return renderElement(`Trusted${++count}`, tag, props);
}
type Fixture = typeof import('./trusted-types.fixture');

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
