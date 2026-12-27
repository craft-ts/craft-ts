import {
  withProviders,
  CraftTemporalRuntime,
  craftMethod,
  craftUse,
  fromEventToSource$,
  state,
  type TemporalTaskHandle,
  craftPrivate,
  craftExpose,
  type CraftServiceInput,
  emitOutput,
} from '@craft-ts/core';
import { type SendContextPayload } from './send-context-session';
import { craftService } from '@craft-ts/core';
import { liveRegion } from '@craft-ts/component';
import { craftComponent } from '@craft-ts/component';
import {
  button,
  dialog,
  div,
  fieldset,
  footer,
  header,
  input,
  label,
  pre,
  legend,
  section,
  span,
  strong,
  textarea,
} from '@craft-ts/component';
import type {
  CraftComponent,
  Input,
  InputValue,
  Output,
} from '@craft-ts/component';
import { captureAiDomStyles } from './ai-dom-capture';
import { withMaskingNotice } from './send-context-mask';
import { aiTheme } from './ai-overlay.style';
import { aiDialog } from './ai-send-dialog.style';

type AiDialogPayload = SendContextPayload & {
  readonly captureElement?: Element;
  readonly captureTextContent?: boolean;
};

/** A prepared prompt and what it was built from: it goes as it is shown. */
type Preview = Readonly<{
  content: string;
  instruction: string;
  options: PromptOptions;
}>;

type PromptOptions = {
  readonly includeClickedElement: boolean;
  readonly includeComponent: boolean;
  readonly includeAppSnapshot: boolean;
  readonly includeDomStyles: boolean;
  readonly includePageDomStyles: boolean;
};

const DEFAULT_PROMPT_OPTIONS: PromptOptions = {
  includeClickedElement: true,
  includeComponent: true,
  includeAppSnapshot: true,
  includeDomStyles: false,
  includePageDomStyles: false,
};

function formatPrompt(
  payload: AiDialogPayload & { instruction: string },
  options: PromptOptions,
  captures: {
    readonly component?: unknown;
    readonly page?: unknown;
  },
): string {
  const clickedElement = payload.clickedElement ?? {
    tagName: 'unknown',
    textContent: '',
    outerHTML: payload.outerHTML,
  };
  const sections = [`# Instruction`, payload.instruction, ``];

  if (options.includeComponent) {
    sections.push(
      `# Component information`,
      `- hostName: ${payload.hostName}`,
      `- tagList: ${JSON.stringify(payload.tagList)}`,
      `- coords: (${payload.coords.x}, ${payload.coords.y})`,
      ``,
      `# Component host outerHTML (truncated)`,
      '```html',
      payload.outerHTML,
      '```',
      ``,
    );
  }

  if (options.includeClickedElement) {
    sections.push(
      `# Clicked element`,
      `- tagName: ${clickedElement.tagName}`,
      `- textContent: ${JSON.stringify(clickedElement.textContent)}`,
      `# Clicked element outerHTML (truncated)`,
      '```html',
      clickedElement.outerHTML,
      '```',
      ``,
    );
  }

  if (options.includeDomStyles && captures.component !== undefined) {
    sections.push(
      `# Component DOM + computed CSS styles`,
      '```json',
      JSON.stringify(captures.component, null, 2),
      '```',
      ``,
    );
  }

  if (options.includePageDomStyles && captures.page !== undefined) {
    sections.push(
      `# Full page DOM + computed CSS styles`,
      '```json',
      JSON.stringify(captures.page, null, 2),
      '```',
      ``,
    );
  }

  if (options.includeAppSnapshot) {
    const snapshotJson = (() => {
      try {
        return JSON.stringify(payload.snapshot, null, 2);
      } catch {
        return '[unserializable snapshot]';
      }
    })();
    sections.push(
      `# App snapshot (${payload.snapshot.length} reports)`,
      '```json',
      snapshotJson,
      '```',
    );
  }

  return withMaskingNotice(sections.join('\n'));
}

/**
 * Everything the dialog remembers: its draft instruction, its options, and the
 * copy in flight. It lives in a service so a rerender finds the same draft.
 */
const { AiSendDialogState, provideAiSendDialogState } = craftService(
  { name: 'aiSendDialogState', providedIn: 'toProvide' },
  function* (input: {
    readonly $provided: {
      readonly payload: CraftServiceInput<AiDialogPayload>;
      readonly onClose: Output<() => void>;
    };
  }) {
    const { payload, onClose } = input.$provided;
    const temporalRuntime = yield* CraftTemporalRuntime();
    type InstructionState = (() => string) & {
      setInstruction: (value: string) => Generator<never, unknown, unknown>;
    };
    type CopiedState = (() => boolean) & {
      setCopied: (value: boolean) => Generator<never, unknown, unknown>;
    };
    type PromptOptionsState = (() => PromptOptions) & {
      setPromptOptions: (
        value: PromptOptions,
      ) => Generator<never, unknown, unknown>;
    };
    type CaptureState = (() => boolean) & {
      setCaptureInProgress: (
        value: boolean,
      ) => Generator<never, unknown, unknown>;
    };
    type ErrorState = (() => string) & {
      setCaptureError: (value: string) => Generator<never, unknown, unknown>;
    };

    // This component ships in a published package, so its inferred type goes
    // through declaration emit. Reactive values carry `unique symbol`s that
    // the emitter cannot name (TS4023),
    // so the signals stay local and the context exposes plain accessors only.
    const instruction = (yield* craftPrivate(
      state('sendDialogInstruction', '', function* ({ set }) {
        yield* craftMethod('setInstruction', (value: string) => set(value));
      }),
    )) as unknown as InstructionState;
    const copied = (yield* craftPrivate(
      state('sendDialogCopied', false, function* ({ set }) {
        yield* craftMethod('setCopied', (value: boolean) => set(value));
      }),
    )) as unknown as CopiedState;
    const promptOptions = (yield* craftPrivate(
      state(
        'sendDialogPromptOptions',
        DEFAULT_PROMPT_OPTIONS,
        function* ({ set }) {
          yield* craftMethod('setPromptOptions', (value: PromptOptions) =>
            set(value),
          );
        },
      ),
    )) as unknown as PromptOptionsState;
    const captureInProgress = (yield* craftPrivate(
      state('captureInProgress', false, function* ({ set }) {
        yield* craftMethod('setCaptureInProgress', (value: boolean) =>
          set(value),
        );
      }),
    )) as unknown as CaptureState;
    const captureError = (yield* craftPrivate(
      state('captureError', '', function* ({ set }) {
        yield* craftMethod('setCaptureError', (value: string) => set(value));
      }),
    )) as unknown as ErrorState;

    const preview = yield* craftPrivate(
      state('sendDialogPreview', null as Preview | null, function* ({ set }) {
        yield* craftMethod('setSendDialogPreview', (value: Preview | null) =>
          set(value),
        );
      }),
    );
    const setSendDialogPreview: (value: Preview | null) => void =
      yield* craftPrivate(
        craftMethod('setSendDialogPreview', function* (value: Preview | null) {
          yield* preview.setSendDialogPreview(value);
        }),
      );

    const setCopied: (value: boolean) => void = yield* craftPrivate(
      craftMethod('setCopied', function* (value: boolean) {
        yield* copied.setCopied(value);
      }),
    );
    const setCaptureInProgress: (value: boolean) => void = yield* craftPrivate(
      craftMethod('setCaptureInProgress', function* (value: boolean) {
        yield* captureInProgress.setCaptureInProgress(value);
      }),
    );
    const setCaptureError: (value: string) => void = yield* craftPrivate(
      craftMethod('setCaptureError', function* (value: string) {
        yield* captureError.setCaptureError(value);
      }),
    );

    let copiedTimer: TemporalTaskHandle | null = null;

    const readInstruction = (): string => craftUse(instruction());
    const readCopied = (): boolean => craftUse(copied());
    const readPromptOptions = (): PromptOptions => craftUse(promptOptions());
    const readCaptureInProgress = (): boolean => craftUse(captureInProgress());
    const readCaptureError = (): string => craftUse(captureError());

    fromEventToSource$<KeyboardEvent>(document, 'keydown').subscribe(
      (event) => {
        if (event.key === 'Escape') {
          craftUse(emitOutput(onClose));
        }
      },
    );

    const preparePrompt = (text: string, options: PromptOptions): string => {
      const currentPayload = craftUse(payload());
      const mask = {
        captureTextContent: currentPayload.captureTextContent,
      };
      const componentCapture = options.includeDomStyles
        ? currentPayload.captureElement === undefined
          ? undefined
          : captureAiDomStyles(currentPayload.captureElement, mask)
        : undefined;
      const pageCapture = options.includePageDomStyles
        ? captureAiDomStyles(document.documentElement, mask)
        : undefined;
      return formatPrompt({ ...currentPayload, instruction: text }, options, {
        component: componentCapture,
        page: pageCapture,
      });
    };

    /** The preview, as long as nothing it was built from has changed. */
    const shownPreview = (): Preview | undefined => {
      const shown = craftUse(preview());
      return shown &&
        shown.instruction === readInstruction().trim() &&
        shown.options === readPromptOptions()
        ? shown
        : undefined;
    };
    const previewText = (): string => shownPreview()?.content ?? '';
    const togglePreview = (): void => {
      setCaptureError('');
      if (shownPreview()) {
        setSendDialogPreview(null);
        return;
      }
      const instruction = readInstruction().trim();
      const options = readPromptOptions();
      try {
        setSendDialogPreview({
          content: preparePrompt(instruction, options),
          instruction,
          options,
        });
      } catch (error) {
        setCaptureError(
          error instanceof Error
            ? error.message
            : 'Impossible de préparer l’aperçu.',
        );
      }
    };

    const copy = () => {
      const text = readInstruction().trim();
      if (!text || readCaptureInProgress()) return;

      const options = readPromptOptions();
      setCopied(false);
      setCaptureError('');
      setCaptureInProgress(true);
      setTimeout(() => {
        try {
          const content =
            shownPreview()?.content ?? preparePrompt(text, options);
          void navigator.clipboard
            .writeText(content)
            .then(() => {
              setCopied(true);
              copiedTimer?.cancel();
              copiedTimer = temporalRuntime.schedule(
                () => {
                  setCopied(false);
                },
                2500,
                {
                  kind: 'ai-copy-feedback',
                  owner: 'ai-send-dialog',
                },
              );
            })
            .catch(() => {
              setCaptureError('Impossible de copier le prompt.');
            })
            .finally(() => {
              setCaptureInProgress(false);
            });
        } catch (error) {
          setCaptureError(
            error instanceof Error
              ? error.message
              : 'Impossible de préparer le prompt.',
          );
          setCaptureInProgress(false);
        }
      }, 0);
    };

    yield* craftExpose('payload', payload);
    yield* craftExpose('onClose', onClose);
    yield* craftExpose('instruction', readInstruction);
    yield* craftExpose('writeInstruction', instruction.setInstruction);
    yield* craftExpose('copied', readCopied);
    yield* craftExpose('options', readPromptOptions);
    yield* craftExpose('writeOptions', promptOptions.setPromptOptions);
    yield* craftExpose('captureInProgress', readCaptureInProgress);
    yield* craftExpose('captureError', readCaptureError);
    yield* craftExpose('copy', copy);
    yield* craftExpose('previewText', previewText);
    yield* craftExpose('togglePreview', togglePreview);
  },
);

/**
 * Modal that collects an instruction and copies the formatted prompt, with the
 * captured component context and app snapshot, to the clipboard.
 */
export const AiSendDialog = craftComponent(
  'AiSendDialog',
  function* (_inputs: {
    readonly payload: Input<AiDialogPayload>;
    readonly onClose: Output<() => void>;
  }) {
    const {
      payload,
      onClose,
      instruction,
      writeInstruction,
      copied,
      options,
      writeOptions,
      captureInProgress,
      captureError,
      copy,
      previewText,
      togglePreview,
    } = yield* AiSendDialogState();
    return dialog(
      {
        class: [aiTheme.root, aiDialog.overlay],
        // The colour-mode axis of aiTheme.root: applySendContextTheme writes it once
        // the overlay is mounted; the template only declares that this element owns it.
        'data-craftAiScheme': undefined,
        open: true,
        labelledBy: 'craft-ai-dialog-title',
        onClose: () => onClose(),
      },
      div(
        {
          class: aiDialog.card,
        },
        [
          header({ class: aiDialog.header }, [
            strong({ id: 'craft-ai-dialog-title' }, 'Send context to AI'),
            button(
              'aiDialogClose',
              {
                type: 'button',
                class: aiDialog.close,
                'aria-label': 'Close',
                click: () => onClose(),
              },
              '×',
            ),
          ]),

          section({ class: aiDialog.context }, [
            div([
              span({ class: aiDialog.contextLabel }, 'Component:'),
              function* () {
                return (yield* payload()).hostName;
              },
            ]),
            div([
              span({ class: aiDialog.contextLabel }, 'Coords:'),
              function* () {
                const value = yield* payload();
                return `(${value.coords.x}, ${value.coords.y})`;
              },
            ]),
            div([
              span({ class: aiDialog.contextLabel }, 'Snapshot:'),
              function* () {
                return `${(yield* payload()).snapshot.length} report(s)`;
              },
            ]),
          ]),

          fieldset({ class: aiDialog.options }, [
            legend({ class: aiDialog.legend }, 'Contenu à copier'),
            label({ class: aiDialog.option }, [
              input('aiIncludeClickedElement', {
                type: 'checkbox',
                class: aiDialog.checkbox,
                checked: () => options().includeClickedElement,
                *change(event) {
                  yield* writeOptions({
                    ...options(),
                    includeClickedElement: (event.target as HTMLInputElement)
                      .checked,
                  });
                },
              }),
              span('Élément ciblé'),
            ]),
            label({ class: aiDialog.option }, [
              input('aiIncludeComponent', {
                type: 'checkbox',
                class: aiDialog.checkbox,
                checked: () => options().includeComponent,
                *change(event) {
                  yield* writeOptions({
                    ...options(),
                    includeComponent: (event.target as HTMLInputElement)
                      .checked,
                  });
                },
              }),
              span('Informations du composant'),
            ]),
            label({ class: aiDialog.option }, [
              input('aiIncludeAppSnapshot', {
                type: 'checkbox',
                class: aiDialog.checkbox,
                checked: () => options().includeAppSnapshot,
                *change(event) {
                  yield* writeOptions({
                    ...options(),
                    includeAppSnapshot: (event.target as HTMLInputElement)
                      .checked,
                  });
                },
              }),
              span('État de l’application'),
            ]),
            label({ class: aiDialog.option }, [
              input('aiIncludeDomStyles', {
                type: 'checkbox',
                class: aiDialog.checkbox,
                checked: () => options().includeDomStyles,
                *change(event) {
                  yield* writeOptions({
                    ...options(),
                    includeDomStyles: (event.target as HTMLInputElement)
                      .checked,
                  });
                },
              }),
              span('DOM du composant et styles CSS calculés'),
            ]),
            label({ class: aiDialog.option }, [
              input('aiIncludePageDomStyles', {
                type: 'checkbox',
                class: aiDialog.checkbox,
                checked: () => options().includePageDomStyles,
                *change(event) {
                  yield* writeOptions({
                    ...options(),
                    includePageDomStyles: (event.target as HTMLInputElement)
                      .checked,
                  });
                },
              }),
              span('DOM complet de la page et styles CSS calculés'),
            ]),
            div(
              {
                class: aiDialog.warning,
                hidden: () =>
                  !(
                    options().includeDomStyles || options().includePageDomStyles
                  ),
              },
              'La capture DOM peut prendre quelques instants, bloquer l’interface et produire une payload volumineuse.',
            ),
          ]),

          label(
            { class: aiDialog.label, htmlFor: 'craft-ai-instruction' },
            'Instruction',
          ),
          textarea('aiDialogInstruction', {
            id: 'craft-ai-instruction',
            class: aiDialog.textarea,
            rows: 6,
            value: instruction,
            placeholder: 'Describe what you want the AI to do…',
            *input(event) {
              yield* writeInstruction(
                (event.target as HTMLTextAreaElement).value,
              );
            },
          }),

          div(
            { class: aiDialog.warning },
            'Les textes et valeurs privés sont remplacés par [REDACTED] (sauf choix contraire de l’application). Aucune capture d’écran n’est prise.',
          ),
          pre(
            {
              class: aiDialog.preview,
              'data-ai-preview': '',
              'aria-label': 'Exactement ce qui sera copié',
              tabindex: 0,
              hidden: () => !previewText(),
            },
            previewText,
          ),

          // Toggled by `hidden` rather than `ifNode`, which needs a *named*
          // craft value and would leak the same internal symbols into the type.
          liveRegion(
            { politeness: 'polite' },
            div(
              {
                class: aiDialog.success,
                hidden: () => !copied(),
              },
              'Copié dans le presse-papier ✓',
            ),
          ),
          liveRegion(
            { politeness: 'assertive' },
            div(
              {
                class: aiDialog.warning,
                hidden: () => !captureError(),
              },
              captureError,
            ),
          ),

          footer({ class: aiDialog.footer }, [
            button(
              'aiDialogCancel',
              {
                type: 'button',
                class: aiDialog.cancel,
                click: () => onClose(),
              },
              'Fermer',
            ),
            button(
              'aiDialogPreview',
              {
                type: 'button',
                class: aiDialog.cancel,
                'aria-expanded': () => !!previewText(),
                click: togglePreview,
              },
              () => (previewText() ? 'Masquer l’aperçu' : 'Aperçu'),
            ),
            button(
              'aiDialogCopy',
              {
                type: 'button',
                class: aiDialog.copy,
                'data-craftAiCopy': () => (copied() ? 'done' : null),
                disabled: () => !instruction().trim() || captureInProgress(),
                click: copy,
              },
              () =>
                captureInProgress()
                  ? 'Préparation…'
                  : copied()
                    ? '✓ Copié'
                    : '⧉ Copier',
            ),
          ]),
        ],
      ),
    );
  },
).pipe(
  withProviders(({ payload, onClose }) => [
    provideAiSendDialogState({ payload, onClose }),
  ]),
) as unknown as CraftComponent<
  {
    readonly payload: InputValue<AiDialogPayload>;
    readonly onClose: () => void;
  },
  any
>;
