import { eventValue } from '../../../event-value';
import {
  button,
  craftComponent,
  div,
  heading,
  ifNode,
  input,
  label,
  p,
  section,
  span,
} from '@craft-ts/component';
import {
  afterRecomputation,
  craftComputed,
  craftService,
  craftSleep,
  craftStateMachine,
  craftUnique,
  initStateMachine,
  insertReactOnMutation,
  insertQueryPipe,
  insertStatePipe,
  insertStateMachinePipe,
  mutation,
  on$,
  source$,
  state,
  query,
  transitionStep,
  withBackNavigation,
  withStateMachineHistory,
  craftExpose,
} from '@craft-ts/core';
import { example } from '../../shared/example.style';
import { editor } from './editor.style';
import { buttonUi } from '@craft-ts/ui/style';

type Profile = {
  name: string;
  email: string;
};

const INITIAL_PROFILE: Profile = {
  name: 'Ada Lovelace',
  email: 'ada@craft-ts.dev',
};

/**
 * The read-only switch below is a real DI dependency of the machine's
 * source-driven save workflow, not a value the component passes in.
 */
const { ProfilePermissions } = craftService(
  { name: 'ProfilePermissions', providedIn: 'global' },
  function* () {
    yield* state('readOnly', false, ({ update }) => ({
      toggle: () => update((current) => !current),
    }));

  },
);

export const {
  ProfileEditorStateMachineView,
  provideProfileEditorStateMachineView,
} = craftService(
  { name: 'profileEditorStateMachineView', providedIn: 'toProvide' },
  function* () {
    const permissions = yield* ProfilePermissions();

    yield* craftStateMachine(
      'machine',

      // 1. The machine's context: every primitive its steps and workflows use.
      function* () {
        const edit$ = yield* source$<void>('edit$');
        const cancel$ = yield* source$<void>('cancel$');
        const saveRequest$ = yield* source$<Profile>('saveRequest$');
        const restore$ = yield* source$<Profile>('restore$');

        const saveProfile = yield* mutation('saveProfile', {
          method: afterRecomputation(
            saveRequest$.value,
            (profile) => profile ?? INITIAL_PROFILE,
          ),
          loader: function* ({ params }) {
            yield* craftSleep(600, { owner: 'profile-editor-save' });
            return params;
          },
        });

        const profileQuery = yield* query(
          'profileQuery',
          {
            params: () => 'initial',
            loader: function* () {
              yield* craftSleep(300, { owner: 'profile-editor-load' });
              return { ...INITIAL_PROFILE };
            },
          },
          insertQueryPipe(
            insertReactOnMutation(saveProfile, {
              optimisticUpdate: ({ mutationParams }) => mutationParams,
              update: ({ mutationParams }) => mutationParams,
              reload: { onMutationException: true },
            }),
            function* ({ resource }) {
              return {
                // eslint-disable-next-line craft-ts/prefer-resource-default-value -- `draft` is seeded from this value and needs it never undefined; `defaultValue` does not narrow `value` yet.
                profileSource: yield* craftComputed(
                  'profileSource',
                  function* () {
                    return (yield* resource.value()) ?? INITIAL_PROFILE;
                  },
                ),
              };
            },
          ),
        );

        const draft = yield* state(
          'draft',
          profileQuery.profileSource,
          insertStatePipe(
            ({ set }) => ({
              restoreFromCancel: on$(restore$, (profile) => set(profile)),
            }),
            function* ({ update, state: current }) {
              return {
                setName: (name: string) =>
                  update((profile) => ({ ...profile, name })),
                setEmail: (email: string) =>
                  update((profile) => ({ ...profile, email })),
                isValid: yield* craftComputed('isValid', function* () {
                  const profile = yield* current();
                  return (
                    profile.name.trim().length > 0 &&
                    profile.email.includes('@')
                  );
                }),
              };
            },
          ),
        );

        // The machine leaves `saving` when the mutation settles: a computed
        // over `matchStatus`, since a mutation exposes no raw `status`.
        const saveSettled = yield* craftComputed('saveSettled', function* () {
          return yield* saveProfile.matchStatus({
            loading: () => false,
            resolved: () => true,
            otherwise: () => false,
          });
        });

        return {
          profileQuery,
          draft,
          saveProfile,
          saveSettled,
          edit$,
          cancel$,
          saveRequest$,
          restore$,
        };
      },

      // 2. The transitions. Each key is the step the machine ENTERS, so
      // `transit()` inside a block targets that block's step. Resource actions
      // are driven by sources, not called from these transition callbacks.
      function* (context, transit) {
        return {
          reading: transitionStep(function* () {
            // No static initial state: the first accepted transit defines it.
            yield* initStateMachine(() => transit());

            // Leaving `saving` is not an event — it is the mutation settling.
            afterRecomputation(context.saveSettled, function* (settled) {
              if (settled) {
                yield* transit();
              }
            });

            yield* on$(context.cancel$, function* () {
              yield* transit();
            });
          }),

          editing: transitionStep(function* () {
            yield* on$(context.edit$, () => transit());
          }),

          saving: transitionStep(function* () {
            afterRecomputation(
              context.saveProfile.isLoading,
              function* (isLoading) {
                if (isLoading) {
                  yield* transit();
                }
              },
            );
          }),
        };
      },

      // 3. What each step works with, plus the copy the UI shows for it.
      function* (context) {
        return {
          reading: {
            hint: 'The saved profile is the source of truth. “Edit” opens the draft.',
            draft: context.draft,
          },
          editing: {
            hint: 'The draft is live. “Save” is validated before the source triggers the mutation.',
            draft: context.draft,
          },
          saving: {
            hint: 'The mutation is in flight. The machine returns to “reading” once it settles.',
            saveProfile: context.saveProfile,
          },
        };
      },

      // 4. The insertion: derived values, step flags, selectors over the step
      // context, and composed methods — the same shape state/query/mutation
      // insertions have. The history is not part of the machine core either:
      // `withStateMachineHistory` is just another insertion, merged in here.
      insertStateMachinePipe(
        withStateMachineHistory(
          {
            persist: craftUnique({
              storeName: 'demo',
              key: 'profile-editor',
            }),
          },
          withBackNavigation(),
        ),
        function* ({ context, currentStep, currentStepWithContext, insertions }) {
          function* stepState(step: string) {
            return yield* craftComputed('computed', `${step}Step`, function* () {
              return (yield* currentStep()) === step ? 'active' : null;
            });
          }

          return {
            profileLabel: yield* craftComputed('profileLabel', function* () {
              const profile =
                (yield* context.saveProfile.value()) ??
                (yield* context.profileQuery.value()) ??
                INITIAL_PROFILE;
              return `${profile.name} <${profile.email}>`;
            }),
            profileIsLoading: context.profileQuery.isLoading,
            draftName: yield* craftComputed('draftName', function* () {
              return (yield* context.draft()).name;
            }),
            draftEmail: yield* craftComputed('draftEmail', function* () {
              return (yield* context.draft()).email;
            }),
            readingStep: yield* stepState('reading'),
            editingStep: yield* stepState('editing'),
            savingStep: yield* stepState('saving'),
            isReading: yield* craftComputed('isReading', function* () {
              return (yield* currentStepWithContext()).step === 'reading';
            }),
            isEditing: yield* craftComputed('isEditing', function* () {
              return (yield* currentStepWithContext()).step === 'editing';
            }),
            stepHint: yield* craftComputed('stepHint', function* () {
              const current = yield* currentStepWithContext();
              return current.step === 'saving'
                ? ''
                : 'hint' in current && typeof current.hint === 'string'
                  ? current.hint
                  : '';
            }),
            submitBlocked: yield* craftComputed('submitBlocked', function* () {
              return (
                !(yield* context.draft.isValid()) ||
                (yield* permissions.readOnly())
              );
            }),
            historyLabel: yield* craftComputed('historyLabel', function* () {
              const entries = yield* insertions.history();
              const cursor = yield* insertions.historyCursor();
              return `step ${cursor + 1} of ${entries.length}`;
            }),
            backDisabled: yield* craftComputed('backDisabled', function* () {
              return !(yield* insertions.canGoBack());
            }),
            forwardDisabled: yield* craftComputed('forwardDisabled', function* () {
              return !(yield* insertions.canGoForward());
            }),
            requestEdit: () => context.edit$.emit(),
            requestCancel: function* () {
              const persisted =
                (yield* context.saveProfile.value()) ??
                (yield* context.profileQuery.value()) ??
                INITIAL_PROFILE;
              context.restore$.emit(persisted);
              context.cancel$.emit();
            },
            requestSubmit: function* () {
              const profile = yield* context.draft();
              if (
                !profile.name.trim() ||
                !profile.email.includes('@') ||
                (yield* permissions.readOnly())
              ) {
                return;
              }
              context.saveRequest$.emit(profile);
            },
            setName: function* (name: string) {
              yield* context.draft.setName(name);
            },
            setEmail: function* (email: string) {
              yield* context.draft.setEmail(email);
            },
          };
        },
      ),
    );

    yield* craftExpose('permissions', permissions);
  },
);

const ProfileEditorStateMachine = craftComponent(
  'ProfileEditorStateMachine',
  {
    providers: [provideProfileEditorStateMachineView()],
  },
  () => section({ class: example.card }, [
        heading({ class: example.title }, 'State machine — profile editor'),
        p(
          { class: example.text, 'data-exampleText': 'muted' },
          'reading → editing → saving → reading. Every move goes through transit(), while the save is driven by reactive sources.',
        ),

        div({ class: editor.steps }, [
          span(
            { class: editor.step, 'data-editorStep': ProfileEditorStateMachineView.machine.readingStep },
            'reading',
          ),
          span(
            { class: editor.step, 'data-editorStep': ProfileEditorStateMachineView.machine.editingStep },
            'editing',
          ),
          span(
            { class: editor.step, 'data-editorStep': ProfileEditorStateMachineView.machine.savingStep },
            'saving',
          ),
        ]),

        p({ class: editor.hint }, ProfileEditorStateMachineView.machine.stepHint),

        ifNode(
          ProfileEditorStateMachineView.machine.isReading,
          () =>
            ifNode(
              ProfileEditorStateMachineView.machine.profileIsLoading,
              () =>
                div({ class: editor.loadingPanel }, [
                  span({ class: example.spinner, 'aria-hidden': 'true' }),
                  p('Loading profile…'),
                ]),
              () =>
                div({ class: editor.panel }, [
                  p(['Saved profile: ', ProfileEditorStateMachineView.machine.profileLabel]),
                  div({ class: example.row }, [
                    button(
                      'edit',
                      {
                        class: buttonUi.root,
                        'data-variant': 'primary',
                        type: 'button',
                        click: ProfileEditorStateMachineView.machine.requestEdit,
                      },
                      'Edit',
                    ),
                  ]),
                ]),
            ),
          () =>
            ifNode(
              ProfileEditorStateMachineView.machine.isEditing,
              () =>
                div({ class: editor.panel }, [
                  div({ class: editor.field }, [
                    label(
                      'profile-name-label',
                      { class: editor.label, for: 'profile-name' },
                      'Name',
                    ),
                    input('profile-name', {
                      class: example.input,
                      'data-exampleField': 'wide',
                      id: 'profile-name',
                      type: 'text',
                      value: ProfileEditorStateMachineView.machine.draftName,
                      *input(event) {
                        yield* ProfileEditorStateMachineView.machine.setName(eventValue(event));
                      },
                    }),
                  ]),
                  div({ class: editor.field }, [
                    label(
                      'profile-email-label',
                      { class: editor.label, for: 'profile-email' },
                      'Email',
                    ),
                    input('profile-email', {
                      class: example.input,
                      'data-exampleField': 'wide',
                      id: 'profile-email',
                      type: 'email',
                      value: ProfileEditorStateMachineView.machine.draftEmail,
                      *input(event) {
                        yield* ProfileEditorStateMachineView.machine.setEmail(eventValue(event));
                      },
                    }),
                  ]),
                  ifNode(ProfileEditorStateMachineView.machine.submitBlocked, () =>
                    p(
                      { class: example.text, 'data-exampleText': 'error' },
                      'Save is blocked: the draft is invalid, or the profile is read-only.',
                    ),
                  ),
                  div({ class: example.row }, [
                    button(
                      'save',
                      {
                        class: buttonUi.root,
                        'data-variant': 'primary',
                        type: 'button',
                        click: ProfileEditorStateMachineView.machine.requestSubmit,
                      },
                      'Save',
                    ),
                    button(
                      'cancel',
                      {
                        type: 'button',
                        class: buttonUi.root, 'data-variant': 'secondary',
                        click: ProfileEditorStateMachineView.machine.requestCancel,
                      },
                      'Cancel',
                    ),
                  ]),
                ]),
              () => div({ class: editor.panel }, [p('Saving…')]),
            ),
        ),

        div({ class: editor.toolbar }, [
          button(
            'history-back',
            {
              type: 'button',
              class: buttonUi.root, 'data-variant': 'secondary',
              disabled: ProfileEditorStateMachineView.machine.backDisabled,
              click: ProfileEditorStateMachineView.machine.back,
            },
            '← Back',
          ),
          button(
            'history-forward',
            {
              type: 'button',
              class: buttonUi.root, 'data-variant': 'secondary',
              disabled: ProfileEditorStateMachineView.machine.forwardDisabled,
              click: ProfileEditorStateMachineView.machine.forward,
            },
            'Forward →',
          ),
          span(ProfileEditorStateMachineView.machine.historyLabel),
        ]),

        div({ class: editor.toolbar }, [
          button(
            'toggle-read-only',
            {
              type: 'button',
              class: buttonUi.root, 'data-variant': 'secondary',
              click: ProfileEditorStateMachineView.permissions.readOnly.toggle,
            },
            'Toggle read-only',
          ),
          ifNode(
            ProfileEditorStateMachineView.permissions.readOnly,
            () => span('read-only: on — saving is blocked'),
            () => span('read-only: off'),
          ),
        ]),
      ]),
);

export default ProfileEditorStateMachine;
