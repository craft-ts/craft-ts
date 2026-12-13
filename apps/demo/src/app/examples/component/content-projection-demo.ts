import {
  button,
  content,
  craftTemplate,
  div,
  forNode,
  ifNode,
  li,
  p,
  renderTemplate,
  section,
  span,
  ul,
  heading,
  headingSection,
} from '@craft-ts/component';
import { craftComponent } from '@craft-ts/component';
import {
  withProviders,
  craftService,
  state,
  craftExpose,
  on$,
  source$,
  craftMethod,
} from '@craft-ts/core';

import { card } from './content-projection-card';
import { toolbarAction, userBadge } from './content-projection-actions';
import { dialog, toolbar } from './content-projection-overlays';
import { componentUi, projectionDemo } from './component-demos.style';
import { buttonUi } from '@craft-ts/ui/style';

interface DemoUser {
  readonly id: number;
  readonly name: string;
  readonly role: string;
}

const userRow = craftTemplate<{
  readonly $implicit: DemoUser;
  readonly index: number;
}>(({ $implicit: user, index }) =>
  li({ class: projectionDemo.row }, [
    span(`${index + 1}. ${user.name}`),
    userBadge({
      role: function* () {
        return user.role;
      },
    }),
  ]),
);

export const { ContentProjectionDemoView, provideContentProjectionDemoView } =
  craftService(
    { name: 'contentProjectionDemoView', providedIn: 'toProvide' },
    function* () {
      yield* state('showToolbar', true, function* ({ update }) {
        yield* craftMethod('toggle', () => update((visible) => !visible));
      });
      const confirmed$ = yield* source$('confirmed$');
      yield* state('dialogOpen', false, function* ({ set }) {
        yield* craftMethod('open', () => set(true));
        yield* craftMethod('closeFromToolbar', () => set(false));
        yield* craftExpose('confirmed$', confirmed$);
        yield* on$(confirmed$, () => set(false));
      });
      yield* state(
        'lastActionLabel',
        'No action triggered yet.',
        function* ({ set }) {
          yield* craftMethod('recordSave', () => set('Last action: Save'));
          yield* craftMethod('recordCancel', () => set('Last action: Cancel'));
          yield* craftMethod('recordDirect', () =>
            set('Last action: Direct action'),
          );
          yield* on$(confirmed$, () => set('Last action: Confirm'));
        },
      );
      const users = [
        { id: 1, name: 'Ada Lovelace', role: 'Algorithm pioneer' },
        { id: 2, name: 'Grace Hopper', role: 'Compilers and systems' },
        { id: 3, name: 'Margaret Hamilton', role: 'Embedded software' },
      ] satisfies readonly DemoUser[];

      yield* craftExpose('users', users);
    },
  );

export const contentProjectionDemo = craftComponent(
  'contentProjectionDemo',
  () =>
    section({ class: componentUi.page, 'data-componentPage': 'wide' }, [
      heading('Content projection and logical contracts'),
      headingSection([
        p(
          'Each case uses content() or renderContent() without a runtime registry: the same component can be rendered directly or projected.',
        ),
        card({
          header: content(() => heading('Header slot provided by the page')),
          body: content(() => [
            p(
              { class: projectionDemo.content, 'data-projection': 'content' },
              'The content follows the slot DOM contract.',
            ),
            ul(
              { class: projectionDemo.list },
              forNode(
                ContentProjectionDemoView.users,
                { track: (user) => user.id },
                (user, index) =>
                  renderTemplate(userRow, {
                    $implicit: user,
                    index,
                  }),
              ),
            ),
          ]),
        }),
        card({
          body: () =>
            p(
              { class: projectionDemo.content, 'data-projection': 'content' },
              'This second example projects a single paragraph into the same slot.',
            ),
        }),
        section(
          { class: projectionDemo.case, 'data-testid': 'projection-case' },
          [
            heading('Projection of a keyed collection'),
            p(
              'Toolbar receives ordinary component nodes, renders them with renderContent(), and reconciles them by key.',
            ),
            p(
              { class: projectionDemo.status },
              ContentProjectionDemoView.lastActionLabel,
            ),
            button(
              'ContentProjectionDemoView.showToolbar.toggle',
              {
                class: buttonUi.root,
                'data-variant': 'primary',
                type: 'button',
                click: ContentProjectionDemoView.showToolbar.toggle,
              },
              ifNode(
                'toolbarVisible',
                ContentProjectionDemoView.showToolbar,
                () => 'Hide the toolbar',
                () => 'Show the toolbar',
              ),
            ),
            ifNode(
              'toolbarVisible',
              ContentProjectionDemoView.showToolbar,
              () =>
                toolbar({
                  actions: [
                    toolbarAction({
                      key: 'save',
                      content: () => 'Save',
                      trigger:
                        ContentProjectionDemoView.lastActionLabel.recordSave,
                    }),
                    toolbarAction({
                      key: 'cancel',
                      content: () => 'Cancel',
                      trigger:
                        ContentProjectionDemoView.lastActionLabel.recordCancel,
                    }),
                  ],
                }),
              () => p('The conditional projection is hidden.'),
            ),
            p('The same component, rendered directly:'),
            toolbarAction({
              key: 'direct',
              content: () => 'Direct action',
              trigger: ContentProjectionDemoView.lastActionLabel.recordDirect,
            }),
            button(
              'ContentProjectionDemoView.dialogOpen.open',
              {
                class: buttonUi.root,
                'data-variant': 'primary',
                type: 'button',
                click: ContentProjectionDemoView.dialogOpen.open,
              },
              'Open the projected dialog',
            ),
          ],
        ),
        ifNode(
          'dialogVisible',
          ContentProjectionDemoView.dialogOpen,
          () =>
            dialog({
              body: content(() =>
                div([
                  heading('Dialog with optional content'),
                  p(
                    'The body is a free ContentSlot, and the actions are keyed component nodes.',
                  ),
                ]),
              ),
              actions: [
                toolbarAction({
                  key: 'close',
                  content: () => 'Close',
                  trigger:
                    ContentProjectionDemoView.dialogOpen.closeFromToolbar,
                }),
                toolbarAction({
                  key: 'confirm',
                  content: () => 'Confirm',
                  trigger: ContentProjectionDemoView.dialogOpen.confirmed$,
                }),
              ],
            }),
          () => [],
        ),
      ]),
    ]),
).pipe(withProviders(() => [provideContentProjectionDemoView()]));
