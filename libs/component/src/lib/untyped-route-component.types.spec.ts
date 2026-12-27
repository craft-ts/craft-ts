import { describe, it } from 'vitest';
import { loadCraftComponent } from './bridge';
import { craftComponent } from './component';
import { span } from './hyperscript';

const typedPage = craftComponent('untypedRouteTypedPage', () => span('typed'));

/** What an import of a module without types gives, whatever left it untyped. */
declare const untypedModule: any;

describe('loadCraftComponent refuses a component typed any', () => {
  it('accepts a typed component and rejects an untyped one', () => {
    const verify = () => {
      loadCraftComponent(() => Promise.resolve(typedPage));

      // @ts-expect-error the module has no types: the route would prove nothing
      loadCraftComponent(() => Promise.resolve(untypedModule));

      loadCraftComponent(
        // @ts-expect-error the same through a named export of an untyped module
        () => Promise.resolve().then(() => untypedModule.page),
      );

      loadCraftComponent(
        // @ts-expect-error the same through the retry helper of lazy routes
        ({ loadWithRetry }) => loadWithRetry(async () => untypedModule.page),
      );
    };
    void verify;
  });
});
