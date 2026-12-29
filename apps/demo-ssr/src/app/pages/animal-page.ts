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
  BrowserLocation,
  craftComputed,
  craftException,
  craftExpose,
  CraftFieldDirective,
  craftMethod,
  craftService,
  formProps,
  formResult,
  insertForm,
  insertFormSubmit,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  insertStateReactOnMutation,
  mutation,
  state,
  withProviders,
} from '@craft-ts/core';
import { addAnimal } from '../animal/add-animal.fn-client';
import { page as pageStyle } from '../ssr-lab.style';
import { PageLayout } from './page-layout';

type Draft = { name: string; photo: File | undefined };

type Phase =
  | { readonly phase: 'Idle' }
  | { readonly phase: 'Sending' }
  | { readonly phase: 'Added'; readonly message: string }
  | { readonly phase: 'Refused'; readonly message: string };

function eventFile(event: Event): File | undefined {
  const target = event.target;
  return target instanceof HTMLInputElement
    ? (target.files?.item(0) ?? undefined)
    : undefined;
}

export const { SsrAnimalPageView, provideSsrAnimalPageView } = craftService(
  { name: 'ssrAnimalPageView', providedIn: 'toProvide' },
  function* () {
    // Both exist only for a post made without JavaScript.
    const refused = yield* formResult(addAnimal);
    const sent = new URLSearchParams(yield* BrowserLocation.search()).has(
      'envoye',
    );
    const add = yield* mutation('addAnimal', {
      method: (draft: Draft) => draft,
      loader: function* ({ params }) {
        const { name, photo } = params;
        if (!photo) return craftException({ _tag: 'NoFile' }, undefined);
        return yield* addAnimal({ name, photo });
      },
    });
    // What this page knows of the server: how many animals it added.
    const addedAnimals = yield* state(
      'addedAnimals',
      0,
      insertStateReactOnMutation(add, {
        update: ({ mutationValue, stateValue }) =>
          mutationValue ? stateValue + 1 : stateValue,
      }),
    );
    yield* craftExpose('animalCount', addedAnimals);
    const animalForm = yield* state(
      'animalForm',
      {
        name: refused?.values.name ?? '',
        photo: undefined as File | undefined,
      },
      insertForm(
        insertFormSubmit(add),
        insertSelectFormTree('name', insertNoopTypingAnchor),
      ),
    );
    yield* craftExpose('nameField', animalForm.form.selectName());
    yield* craftMethod('chooseAnimalPhoto', (event: Event) =>
      animalForm.form.photo.set(eventFile(event)),
    );
    yield* craftMethod('submitAnimal', () => animalForm.form.submit());
    yield* craftComputed('animalPhase', function* (): Generator<
      unknown,
      Phase
    > {
      if (yield* add.isLoading()) return { phase: 'Sending' };
      const failure = (yield* add.exceptions.list())[0];
      if (failure) return { phase: 'Refused', message: refusal(failure._tag) };
      const added = yield* add.value();
      if (added)
        return { phase: 'Added', message: `${added.name} est ajouté.` };
      if (refused) {
        const messages = [
          ...(refused.errors.fields.name ?? []),
          ...(refused.errors.fields.photo
            ? ['Choisissez une image PNG ou JPEG de 200 Ko au plus.']
            : []),
          ...(refused.error ? [refusal('NotAnImage')] : []),
        ];
        return { phase: 'Refused', message: messages.join(' ') };
      }
      return sent
        ? { phase: 'Added', message: 'Votre animal est ajouté.' }
        : { phase: 'Idle' };
    });
  },
);

function refusal(tag: string): string {
  if (tag === 'NoFile') return 'Choisissez une image avant d’envoyer.';
  if (tag === 'NotAnImage') return 'Ce fichier n’est pas une image.';
  return 'L’envoi a été refusé (nom, taille, type ou connexion).';
}

export const AnimalPage = craftComponent('SsrAnimalPage', function* () {
  const attributes = yield* formProps(addAnimal, { files: true });
  return PageLayout({
    eyebrow: 'Formulaire sans JavaScript',
    heading: 'Ajouter un animal',
    intro:
      'Avant l’hydratation, ou sans JavaScript, le navigateur poste le formulaire et le serveur répond. Ensuite, CraftTS envoie la même fonction serveur.',
    body: content(() =>
      section({ class: pageStyle.card }, [
        form(
          'animal',
          {
            ...attributes,
            class: pageStyle.form,
            *submit(event) {
              event.preventDefault();
              yield* SsrAnimalPageView.submitAnimal();
            },
          },
          [
            label({ htmlFor: 'name', class: pageStyle.label }, 'Nom'),
            input('name', {
              class: pageStyle.input,
              id: 'name',
              name: 'name',
            }).pipe(CraftFieldDirective(SsrAnimalPageView.nameField)),
            label({ htmlFor: 'photo', class: pageStyle.label }, [
              'Photo (PNG ou JPEG, 200 Ko au plus)',
            ]),
            input('animalPhoto', {
              class: pageStyle.input,
              id: 'photo',
              name: 'photo',
              type: 'file',
              accept: 'image/png,image/jpeg',
              change: SsrAnimalPageView.chooseAnimalPhoto,
            }),
            button(
              'add',
              { class: pageStyle.button, type: 'submit' },
              'Ajouter',
            ),
          ],
        ),
        p({ class: pageStyle.text }, [
          'Animaux ajoutés ici : ',
          SsrAnimalPageView.animalCount,
        ]),
        matchNode.exhaustive(SsrAnimalPageView.animalPhase, 'phase', {
          Idle: () => p({ class: pageStyle.text }, 'Aucun envoi.'),
          Sending: () => p({ class: pageStyle.text }, 'Envoi en cours…'),
          Added: (added) =>
            p(
              { class: pageStyle.text, 'data-testid': 'animal-result' },
              added.message,
            ),
          Refused: (refused) =>
            p(
              {
                class: pageStyle.text,
                role: 'alert',
                'data-testid': 'animal-error',
              },
              refused.message,
            ),
        }),
      ]),
    ),
  });
}).pipe(withProviders(() => [provideSsrAnimalPageView()]));
