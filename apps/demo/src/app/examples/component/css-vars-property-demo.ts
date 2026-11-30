import { button, craftComponent, div, heading, p } from '@craft-ts/component';
import { craftService, state, craftMethod } from '@craft-ts/core';
import { CssVarsPageNav } from './css-vars-demo.shared';
import { AssignedMeter, RegisteredMeter } from './css-vars-property.shared';
import { cssVarsDemo } from './css-vars.style';
import { buttonUi } from '@craft-ts/ui/style';

const { CssVarsPropertyDemoView, provideCssVarsPropertyDemoView } =
  craftService(
    { name: 'cssVarsPropertyDemoView', providedIn: 'toProvide' },
    function* () {
      yield* state('meterValue', 78, function* ({ update }) {
        yield* craftMethod('nudge', () =>
          update((current) => (current >= 100 ? 10 : current + 10)),
        );
      });
    },
  );

export const CssVarsPropertyDemo = craftComponent(
  'CssVarsPropertyDemo',
  { providers: [provideCssVarsPropertyDemoView()] },
  () =>
    div({ class: cssVarsDemo.page }, [
      CssVarsPageNav(),
      div({ class: cssVarsDemo.intro }, [
        heading('Registered variables (@property)'),
        p(
          { class: cssVarsDemo.muted },
          'The first meter keeps the registered initial value. The second one is assigned at runtime, and animates because the variable is typed.',
        ),
      ]),
      div({ class: cssVarsDemo.grid }, [
        RegisteredMeter(),
        AssignedMeter({
          value: CssVarsPropertyDemoView.meterValue,
        }),
      ]),
      button(
        'nudgeMeter',
        {
          class: buttonUi.root,
          'data-variant': 'primary',
          type: 'button',
          click: CssVarsPropertyDemoView.meterValue.nudge,
        },
        'Move the second meter',
      ),
    ]),
);

export default CssVarsPropertyDemo;
