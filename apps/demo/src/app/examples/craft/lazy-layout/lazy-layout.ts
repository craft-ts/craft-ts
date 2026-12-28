import {
  article,
  craftComponent,
  CraftRouterOutlet,
  div,
  header,
  p,
  section,
  span,
  strong,
  type Input,
  heading,
  headingSection,
} from '@craft-ts/component';
import {
  craftComputed,
  craftService,
  withProviders,
  type CraftServiceInput,
} from '@craft-ts/core';
import { example } from '../../shared/example.style';

const { LazyLayoutView, provideLazyLayoutView } = craftService(
  { name: 'lazyLayoutView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: { readonly teamId: CraftServiceInput<string> };
  }) {
    yield* craftComputed('layoutRoute', function* () {
      return `/craft/lazy-layout/${yield* inputs.$provided.teamId()}`;
    });
  },
);

const LazyLayoutComponent = craftComponent(
  'LazyLayoutComponent',
  (inputs: {
    readonly teamId: Input<string>;
    readonly someParentRouteData: Input<string>;
  }) =>
    section({ class: example.stack }, [
      header({ class: example.hero }, [
        span('Inherited parent bindings'),
        heading(
          { class: example.title },
          'Parent route values inside a lazy feature',
        ),
        p('This lazy route displays inherited params and data as SFC inputs.'),
      ]),
      headingSection(
        div({ class: example.split }, [
          article({ class: example.stack }, [
            heading({ class: example.subtitle }, 'Layout component'),
            p([strong('Layout route: '), LazyLayoutView.layoutRoute]),
            p([strong('Parent route input: '), inputs.teamId]),
            p([strong('Parent route data: '), inputs.someParentRouteData]),
          ]),
          CraftRouterOutlet(),
        ]),
      ),
    ]),
).pipe(withProviders(({ teamId }) => [provideLazyLayoutView({ teamId })]));

export default LazyLayoutComponent;
