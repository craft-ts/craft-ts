import { describe, expect, it } from 'vitest';
import { CraftInjector, runInCraftContext } from './host/craft-compat';
import {
  createCraftSecurityPolicy,
  DEFAULT_CRAFT_SECURITY_POLICY,
  provideCraftSecurityPolicy,
  ɵinjectCraftSecurityPolicy,
} from './craft-security';

/** Counts every `Error` built while `run` executes, whoever catches it. */
function countErrorsBuilt(run: () => void): number {
  const original = globalThis.Error;
  let built = 0;
  globalThis.Error = new Proxy(original, {
    construct(target, args, newTarget) {
      built += 1;
      return Reflect.construct(target, args, newTarget);
    },
    apply(target, thisArg, args) {
      built += 1;
      return Reflect.apply(target, thisArg, args);
    },
  });
  try {
    run();
  } finally {
    globalThis.Error = original;
  }
  return built;
}

describe('the security policy an injector resolves', () => {
  it('is the default without an error being built when none is provided', () => {
    const injector = CraftInjector.create({
      providers: [],
      parent: CraftInjector.create({ providers: [] }),
    });
    let policy: unknown;

    const built = countErrorsBuilt(() => {
      policy = runInCraftContext(injector, ɵinjectCraftSecurityPolicy);
    });

    expect(policy).toBe(DEFAULT_CRAFT_SECURITY_POLICY);
    expect(built).toBe(0);
  });

  it('is the one an ancestor injector provides', () => {
    const injector = CraftInjector.create({
      providers: [],
      parent: CraftInjector.create({
        providers: [
          provideCraftSecurityPolicy({
            dom: { allowedResourceOrigins: ['https://cdn.example.test'] },
          }),
        ],
      }),
    });

    const policy = runInCraftContext(injector, ɵinjectCraftSecurityPolicy);

    expect(policy).not.toBe(DEFAULT_CRAFT_SECURITY_POLICY);
    expect(policy.dom.allowedResourceOrigins).toContain(
      'https://cdn.example.test',
    );
  });

  it('is the default outside any injection context', () => {
    expect(ɵinjectCraftSecurityPolicy()).toBe(DEFAULT_CRAFT_SECURITY_POLICY);
  });
});

describe('the resource origins a policy accepts', () => {
  const create = (entry: string) => () =>
    createCraftSecurityPolicy({ dom: { allowedResourceOrigins: [entry] } });

  it.each([
    '*',
    'https://*',
    'https://*.com',
    'http://*.example.com',
    'https://cdn*.example.com',
    'https://a.*.example.com',
    'https://*.*.example.com',
    'https://*.example.com/',
    'https://*.example.com/x',
    'https://*.example.com?x',
    'https://u@*.example.com',
    'https://*.example.com:*',
    'https://*.EXAMPLE.com',
    'https://*.1.2.3.4',
    'https://*.example.com.',
    'https://*.example.com:0',
    'https://*.example.com:65536',
    'https://*.exémple.com',
  ])('rejects %s', (entry) => {
    expect(create(entry)).toThrow('CRAFT_SECURITY_POLICY_INVALID');
    expect(create(entry)).toThrow(entry);
  });

  it.each([
    'https://*.example.com',
    'https://*.a.example.com:8443',
    'https://*.example.com:65535',
    // An entry without `*` is taken as it was before.
    'https://cdn.example.test/',
    'HTTP://Example.test',
    'not an origin',
  ])('accepts %s', (entry) => {
    expect(create(entry)).not.toThrow();
  });
});
