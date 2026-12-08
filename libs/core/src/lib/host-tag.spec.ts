import {
  createCraftChildInjector,
  CraftInjector,
  inject,
  runInCraftContext,
  type Provider,
} from './host/craft-compat';
import { ɵCRAFT_INJECTOR_SCOPE } from './host/craft-compat';
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_REGISTER,
  createComponentRegister,
} from './component-register';
import { HOST_TAG_LIST, HostName, provideHostName } from './host-tag';
import { craftUse } from './craft-use';

function createHostInjector(providers: Provider[] = []) {
  const environmentInjector = createCraftChildInjector(
    [
      { provide: ɵCRAFT_INJECTOR_SCOPE, useValue: 'root' },
      {
        provide: COMPONENT_REGISTER as never,
        useValue: createComponentRegister(),
      },
      ...providers,
    ],
    CraftInjector.NULL as CraftInjector,
    'host-tag-spec',
  );
  return environmentInjector;
}

describe('host tags', () => {
  it('should provide HostName through the exported craftService helpers', () => {
    createHostInjector([provideHostName('A')]).run(() => {
      expect(craftUse(HostName())).toBe('A');
      expect(inject(HOST_TAG_LIST)).toEqual(['A#1']);
    });
  });

  it('should append nested host names in parent-to-child order', () => {
    const rootInjector = createHostInjector();
    rootInjector.run(() => {
      const parentInjector = createCraftChildInjector(
        [provideHostName('A')],
        inject(CraftInjector),
      );
      const childInjector = createCraftChildInjector(
        [provideHostName('B')],
        parentInjector,
      );

      runInCraftContext(childInjector, () => {
        expect(craftUse(HostName())).toBe('B');
        expect(inject(HOST_TAG_LIST)).toEqual(['A#1', 'B#2']);
      });
    });
  });

  it('should default the host tag list to an empty array', () => {
    createHostInjector().run(() => {
      expect(inject(HOST_TAG_LIST)).toEqual([]);
    });
  });
});
