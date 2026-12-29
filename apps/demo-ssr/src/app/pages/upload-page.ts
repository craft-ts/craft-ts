import {
  button,
  content,
  craftComponent,
  form,
  input,
  label,
  matchNode,
  p,
  section,
} from '@craft-ts/component';
import {
  cMaxLength,
  craftComputed,
  craftException,
  craftExpose,
  CraftFieldDirective,
  craftMethod,
  craftService,
  insertForm,
  insertFormAttributes,
  insertFormSubmit,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  insertStateReactOnMutation,
  mutation,
  state,
  withProviders,
} from '@craft-ts/core';
import { uploadAvatar } from '../upload/avatar.fn-client';
import { page as pageStyle } from '../ssr-lab.style';
import { PageLayout } from './page-layout';

type Draft = { caption: string; photo: File | undefined };

type Phase =
  | { readonly phase: 'Idle' }
  | { readonly phase: 'Sending' }
  | { readonly phase: 'Stored'; readonly message: string }
  | { readonly phase: 'Refused'; readonly message: string };

function eventFile(event: Event): File | undefined {
  const target = event.target;
  return target instanceof HTMLInputElement
    ? (target.files?.item(0) ?? undefined)
    : undefined;
}

export const { SsrUploadPageView, provideSsrUploadPageView } = craftService(
  { name: 'ssrUploadPageView', providedIn: 'toProvide' },
  function* () {
    const upload = yield* mutation('upload', {
      method: (draft: Draft) => draft,
      loader: function* ({ params }) {
        const { caption, photo } = params;
        if (!photo) {
          return craftException({ _tag: 'NoFile' }, undefined);
        }
        return yield* uploadAvatar({ caption, photo });
      },
    });
    // What this page knows of the server: the names it chose for our files.
    const storedCount = yield* state(
      'storedCount',
      0,
      insertStateReactOnMutation(upload, {
        update: ({ mutationValue, stateValue }) =>
          mutationValue ? stateValue + 1 : stateValue,
      }),
    );
    yield* craftExpose('count', storedCount);
    const uploadForm = yield* state(
      'uploadForm',
      { caption: '', photo: undefined as File | undefined },
      insertForm(
        insertFormSubmit(upload),
        insertSelectFormTree(
          'caption',
          insertNoopTypingAnchor,
          insertFormAttributes(() => ({
            validators: [cMaxLength({ maxLength: 120 })],
          })),
        ),
      ),
    );
    yield* craftExpose('captionField', uploadForm.form.selectCaption());
    // A file input cannot be bound like a text field: the chosen file is
    // written into the form when it changes.
    yield* craftMethod('choosePhoto', (event: Event) =>
      uploadForm.form.photo.set(eventFile(event)),
    );
    yield* craftMethod('submit', () => uploadForm.form.submit());
    yield* craftComputed('phase', function* (): Generator<unknown, Phase> {
      if (yield* upload.isLoading()) return { phase: 'Sending' };
      const failure = (yield* upload.exceptions.list())[0];
      if (failure) return { phase: 'Refused', message: refusal(failure._tag) };
      const stored = yield* upload.value();
      return stored
        ? {
            phase: 'Stored',
            message: `${stored.size} octets reçus pour « ${stored.caption} ». Enregistré sous ${stored.storedAs}`,
          }
        : { phase: 'Idle' };
    });
  },
);

function refusal(tag: string): string {
  if (tag === 'NoFile') return 'Choisissez une image avant d’envoyer.';
  if (tag === 'NotAnImage') return 'Ce fichier n’est pas une image.';
  return 'L’envoi a été refusé (taille, type ou connexion).';
}

export const UploadPage = craftComponent('SsrUploadPage', () =>
  PageLayout({
    eyebrow: 'Fonction serveur avec fichier',
    heading: 'Envoi de fichier vers une fonction serveur',
    intro:
      'Le fichier part en multipart. La fonction déclare sa taille maximale : le serveur compte les octets et coupe à cette limite.',
    body: content(() =>
      section({ class: pageStyle.card }, [
        form(
          'upload',
          {
            class: pageStyle.form,
            *submit(event) {
              event.preventDefault();
              yield* SsrUploadPageView.submit();
            },
          },
          [
            label({ htmlFor: 'caption', class: pageStyle.label }, 'Légende'),
            input('caption', {
              class: pageStyle.input,
              id: 'caption',
            }).pipe(CraftFieldDirective(SsrUploadPageView.captionField)),
            label({ htmlFor: 'photo', class: pageStyle.label }, [
              'Image (PNG ou JPEG, 200 Ko au plus)',
            ]),
            input('photo', {
              class: pageStyle.input,
              id: 'photo',
              type: 'file',
              accept: 'image/png,image/jpeg',
              change: SsrUploadPageView.choosePhoto,
            }),
            button(
              'send',
              { class: pageStyle.button, type: 'submit' },
              'Envoyer',
            ),
          ],
        ),
        p({ class: pageStyle.text }, [
          'Fichiers enregistrés depuis cette page : ',
          SsrUploadPageView.count,
        ]),
        matchNode.exhaustive(SsrUploadPageView.phase, 'phase', {
          Idle: () => p({ class: pageStyle.text }, 'Aucun envoi.'),
          Sending: () => p({ class: pageStyle.text }, 'Envoi en cours…'),
          Stored: (stored) =>
            p(
              { class: pageStyle.text, 'data-testid': 'upload-result' },
              stored.message,
            ),
          Refused: (refused) =>
            p(
              {
                class: pageStyle.text,
                role: 'alert',
                'data-testid': 'upload-error',
              },
              refused.message,
            ),
        }),
      ]),
    ),
  }),
).pipe(withProviders(() => [provideSsrUploadPageView()]));
