import { craftService, state, craftMethod } from '@craft-ts/core';
import type { Category, Product } from '../shared/model';

export type AdminTab = 'products' | 'categories' | 'orders';

export interface GroupDraft {
  readonly id: string;
  readonly categoryId: string;
  readonly min: string;
  readonly max: string;
}

/**
 * Brouillon du formulaire produit. Les nombres restent des chaînes tant qu'on
 * tape : « 4, » ou un champ vidé ne doivent pas être réécrits sous les doigts.
 */
export interface ProductDraft {
  readonly isNew: boolean;
  readonly id: string;
  readonly kind: Product['kind'];
  readonly name: string;
  readonly description: string;
  readonly emoji: string;
  readonly categoryId: string;
  readonly price: string;
  readonly stock: string;
  readonly groups: readonly GroupDraft[];
  /** Éditeur refermé sans décision : la saisie attend d'être reprise. */
  readonly setAside?: boolean;
}

export interface CategoryDraft extends Category {
  readonly isNew: boolean;
}

export interface DeskNotice {
  readonly tone: 'success' | 'error';
  readonly text: string;
}

export function draftFromProduct(product: Product): ProductDraft {
  return {
    isNew: false,
    id: product.id,
    kind: product.kind,
    name: product.name,
    description: product.description,
    emoji: product.emoji ?? '',
    categoryId: product.categoryId,
    price: String(product.price),
    stock: product.kind === 'simple' ? String(product.stock) : '0',
    groups:
      product.kind === 'formule'
        ? product.groups.map((group) => ({
            id: group.id,
            categoryId: group.categoryId,
            min: String(group.min),
            max: String(group.max),
          }))
        : [],
  };
}

// L'identifiant ne dépend que des groupes déjà présents : le même brouillon
// donne le même identifiant, en direct comme au rejeu d'une session.
function nextGroupId(groups: readonly GroupDraft[]): string {
  const taken = new Set(groups.map((group) => group.id));
  let index = groups.length + 1;
  while (taken.has(`group-${index}`)) index += 1;
  return `group-${index}`;
}

function withNewGroup(draft: ProductDraft, categoryId: string): ProductDraft {
  return {
    ...draft,
    groups: [
      ...draft.groups,
      { id: nextGroupId(draft.groups), categoryId, min: '1', max: '1' },
    ],
  };
}

function withGroupChanges(
  draft: ProductDraft | undefined,
  groupId: string,
  changes: Partial<GroupDraft>,
): ProductDraft | undefined {
  return (
    draft && {
      ...draft,
      groups: draft.groups.map((group) =>
        group.id === groupId ? { ...group, ...changes } : group,
      ),
    }
  );
}

const emptyProductDraft = (categoryId: string): ProductDraft => ({
  isNew: true,
  id: '',
  kind: 'simple',
  name: '',
  description: '',
  emoji: '',
  categoryId,
  price: '',
  stock: '10',
  groups: [],
});

/** Vrai dès que fermer l'éditeur ferait perdre quelque chose. */
export function isDraftModified(
  draft: ProductDraft,
  products: readonly Product[],
  defaultCategoryId: string,
): boolean {
  const original = products.find((product) => product.id === draft.id);
  const untouched = draft.isNew
    ? emptyProductDraft(defaultCategoryId)
    : original && draftFromProduct(original);
  // `setAside: undefined` disparaît de la comparaison.
  return (
    JSON.stringify({ ...draft, setAside: undefined }) !==
    JSON.stringify(untouched)
  );
}

// Une saisie mise de côté passe avant une nouvelle ouverture : rien ne
// l'écrase sans « Abandonner » ou « Annuler ».
const openUnlessSetAside = (
  current: ProductDraft | undefined,
  next: ProductDraft,
): ProductDraft => (current?.setAside ? { ...current, setAside: false } : next);

const setAsideIf = (
  draft: ProductDraft | undefined,
  modified: boolean,
): ProductDraft | undefined =>
  draft && modified ? { ...draft, setAside: true } : undefined;

/** Brouillon → produit, ou le message qui explique pourquoi ce n'est pas encore possible. */
export function productFromDraft(
  draft: ProductDraft,
  id: string,
): Product | string {
  const price = Number(draft.price.replace(',', '.'));
  if (!draft.name.trim()) return 'Donnez un nom au produit.';
  if (!draft.price.trim() || !Number.isFinite(price) || price < 0)
    return 'Indiquez un prix positif.';
  const base = {
    id,
    name: draft.name.trim(),
    description: draft.description.trim(),
    categoryId: draft.categoryId,
    price: Math.round(price * 100) / 100,
    ...(draft.emoji.trim() ? { emoji: draft.emoji.trim() } : {}),
  };
  if (draft.kind === 'simple') {
    const stock = Number(draft.stock);
    if (!Number.isInteger(stock) || stock < 0)
      return 'Le stock doit être un nombre entier positif.';
    return { ...base, kind: 'simple', stock };
  }
  if (!draft.groups.length)
    return 'Ajoutez au moins un groupe de choix à la formule.';
  const groups = draft.groups.map((group) => ({
    id: group.id,
    categoryId: group.categoryId,
    min: Number(group.min),
    max: Number(group.max),
  }));
  if (
    groups.some(
      (group) =>
        !Number.isInteger(group.min) ||
        !Number.isInteger(group.max) ||
        group.min < 0 ||
        group.max < 1 ||
        group.max < group.min,
    )
  )
    return 'Chaque groupe demande un minimum ≤ maximum, et au moins 1 choix possible.';
  return { ...base, kind: 'formule', groups };
}

export const { AdminDesk } = craftService(
  { name: 'adminDesk', providedIn: 'global' },
  function* () {
    yield* state('adminTab', 'products' as AdminTab, function* ({ set }) {
      yield* craftMethod('select', (tab: AdminTab) => set(tab));
    });
    yield* state(
      'productDraft',
      undefined as ProductDraft | undefined,
      function* ({ set, update }) {
        yield* craftMethod('create', (categoryId: string) =>
          update((draft) =>
            openUnlessSetAside(draft, emptyProductDraft(categoryId)),
          ),
        );
        yield* craftMethod('openExisting', (next: ProductDraft) =>
          update((draft) => openUnlessSetAside(draft, next)),
        );
        yield* craftMethod('closeFromBackdrop', (modified: boolean) =>
          update((draft) => setAsideIf(draft, modified)),
        );
        yield* craftMethod('closeFromEscape', (modified: boolean) =>
          update((draft) => setAsideIf(draft, modified)),
        );
        yield* craftMethod('resume', () =>
          update((draft) => draft && { ...draft, setAside: false }),
        );
        yield* craftMethod('discard', () => set(undefined));
        yield* craftMethod('closeFromHeader', () => set(undefined));
        yield* craftMethod('cancel', () => set(undefined));
        yield* craftMethod('closeSaved', () => set(undefined));
        yield* craftMethod('chooseSimple', () =>
          update((draft) => draft && { ...draft, kind: 'simple' }),
        );
        // Une formule commence avec un groupe : on n'en ajoute un que s'il n'y en a pas.
        yield* craftMethod('chooseFormula', (firstCategoryId: string) =>
          update(
            (draft) =>
              draft && {
                ...(draft.groups.length
                  ? draft
                  : withNewGroup(draft, firstCategoryId)),
                kind: 'formule',
              },
          ),
        );
        yield* craftMethod('rename', (name: string) =>
          update((draft) => draft && { ...draft, name }),
        );
        yield* craftMethod('changeEmoji', (emoji: string) =>
          update((draft) => draft && { ...draft, emoji }),
        );
        yield* craftMethod('describe', (description: string) =>
          update((draft) => draft && { ...draft, description }),
        );
        yield* craftMethod('changeCategory', (categoryId: string) =>
          update((draft) => draft && { ...draft, categoryId }),
        );
        yield* craftMethod('changePrice', (price: string) =>
          update((draft) => draft && { ...draft, price }),
        );
        yield* craftMethod('changeStock', (stock: string) =>
          update((draft) => draft && { ...draft, stock }),
        );
        yield* craftMethod('addGroup', (categoryId: string) =>
          update((draft) => draft && withNewGroup(draft, categoryId)),
        );
        yield* craftMethod(
          'changeGroupCategory',
          (groupId: string, categoryId: string) =>
            update((draft) => withGroupChanges(draft, groupId, { categoryId })),
        );
        yield* craftMethod('changeGroupMin', (groupId: string, min: string) =>
          update((draft) => withGroupChanges(draft, groupId, { min })),
        );
        yield* craftMethod('changeGroupMax', (groupId: string, max: string) =>
          update((draft) => withGroupChanges(draft, groupId, { max })),
        );
        yield* craftMethod('removeGroup', (groupId: string) =>
          update(
            (draft) =>
              draft && {
                ...draft,
                groups: draft.groups.filter((group) => group.id !== groupId),
              },
          ),
        );
      },
    );
    yield* state(
      'categoryDraft',
      undefined as CategoryDraft | undefined,
      function* ({ set, update }) {
        yield* craftMethod('create', () =>
          set({ isNew: true, id: '', name: '', description: '' }),
        );
        yield* craftMethod('openExisting', (category: Category) =>
          set({ ...category, isNew: false }),
        );
        yield* craftMethod('cancel', () => set(undefined));
        yield* craftMethod('closeSaved', () => set(undefined));
        yield* craftMethod('rename', (name: string) =>
          update((draft) => draft && { ...draft, name }),
        );
        yield* craftMethod('describe', (description: string) =>
          update((draft) => draft && { ...draft, description }),
        );
      },
    );
    yield* state(
      'deskNotice',
      undefined as DeskNotice | undefined,
      function* ({ set }) {
        yield* craftMethod('show', (notice: DeskNotice) => set(notice));
        yield* craftMethod('showFailure', (text: string) =>
          set({ tone: 'error', text }),
        );
        yield* craftMethod('showInvalidProduct', (text: string) =>
          set({ tone: 'error', text }),
        );
        yield* craftMethod('dismiss', () => set(undefined));
        // Ouvrir un éditeur efface le message de l'action précédente.
        yield* craftMethod('clearForNewProduct', () => set(undefined));
        yield* craftMethod('clearForProductEdit', () => set(undefined));
        yield* craftMethod('clearForNewCategory', () => set(undefined));
        yield* craftMethod('clearForCategoryEdit', () => set(undefined));
      },
    );
  },
);
