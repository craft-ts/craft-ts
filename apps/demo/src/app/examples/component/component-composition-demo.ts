import {
  abstract,
  craftException,
  craftService,
  craftComputed,
  state,
  craftExpose,
  craftMethod,
} from '@craft-ts/core';
import {
  button,
  catchTag,
  craftComponent,
  p,
  section,
  withProviders,
  heading,
  headingSection,
} from '@craft-ts/component';
import { componentUi } from './component-demos.style';
import { componentProvidersDemo } from './component-providers-demo';
import { buttonUi } from '@craft-ts/ui/style';

const noAccess = craftException({ _tag: 'NO_ACCESS' });
const { RestrictedData, provideRestrictedData } = craftService(
  { name: 'restrictedData', providedIn: 'abstract' },
  abstract<string | typeof noAccess>(),
);

export const { RestrictedContentView, provideRestrictedContentView } =
  craftService(
    { name: 'restrictedContentView', providedIn: 'toProvide' },
    function* () {
      yield* craftExpose('value', yield* RestrictedData());
    },
  );

const restrictedContent = craftComponent('restrictedContent', () =>
  p({ class: componentUi.restricted }, function* () {
    return `Private data: ${yield* RestrictedContentView.value()}`;
  }),
).pipe(withProviders([provideRestrictedContentView()]));

export const {
  ComponentCompositionDemoView,
  provideComponentCompositionDemoView,
} = craftService(
  { name: 'componentCompositionDemoView', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'canReadRestrictedData',
      false,
      function* ({ update, state: canRead }) {
        yield* craftMethod('toggle', () => update((v) => !v));
        yield* craftComputed('restriction', function* () {
          return (yield* canRead()) ? 'accessible' : noAccess;
        });
      },
    );

    yield* state('lastHandledException', '', function* ({ set }) {
      yield* craftMethod('showNoAccessText', () =>
        set(
          'NO_ACCESS handled by catchTag (the boundary renders no template).',
        ),
      );
    });
  },
);

export const componentCompositionDemo = craftComponent(
  'componentCompositionDemo',
  () =>
    section({ class: componentUi.page }, [
      heading('Reactive composition with providers'),
      p(
        'The provider supplies data to the component. Click to go through the NO_ACCESS handler, then back to the template.',
      ),
      button(
        'accessToggle',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'tonal',
          click: ComponentCompositionDemoView.canReadRestrictedData.toggle,
        },
        'Toggle access',
      ),
      p(ComponentCompositionDemoView.lastHandledException),
      restrictedContent.pipe(
        withProviders([
          provideRestrictedData(
            ComponentCompositionDemoView.canReadRestrictedData.restriction,
          ),
        ]),
        catchTag.exhaustive({
          NO_ACCESS: function* () {
            yield* ComponentCompositionDemoView.lastHandledException.showNoAccessText();
          },
        }),
      )({}),
      headingSection([componentProvidersDemo()]),
    ]),
).pipe(withProviders([provideComponentCompositionDemoView()]));
