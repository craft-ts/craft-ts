import { provideCraftSecurityPolicy } from '@craft-ts/core';
import { craftComponent } from '../src/lib/component';
import { h } from '../src/lib/hyperscript';
import * as security from '../src/lib/security';
import { renderCraftComponent } from '../src/lib/testing';

/**
 * Renders one element, under a policy that allows unsafe HTML and one CDN.
 *
 * In its own file so that a spec can load it again after `vi.resetModules()`,
 * with everything it imports: the Trusted Types policies are kept per module.
 */
export function renderElement(
  name: string,
  tag: string,
  props: (lib: typeof security) => Record<string, unknown>,
) {
  const component = craftComponent(name, () =>
    h(tag as 'div', props(security), []),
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
