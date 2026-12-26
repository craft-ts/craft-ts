import { craftMethod, queryParamCodec, queryParams } from '@craft-ts/core';

/**
 * Les filtres et la page du catalogue vivent dans l'URL : un lien se partage, un
 * rechargement les retrouve. La frappe remplace l'entrée d'historique courante ;
 * le choix d'une catégorie ou d'une page en ajoute une, que Retour défait.
 * Changer de filtre revient à la première page, dans la même écriture.
 */
export const catalogueQueryParams = queryParams(
  'catalogue',
  {
    state: {
      q: { codec: queryParamCodec.string(), fallbackValue: '' },
      category: { codec: queryParamCodec.string(), fallbackValue: 'all' },
      // `?page=2` dans l'URL, 1 ici : zéro, un négatif ou du texte reviennent
      // à la première page.
      page: { codec: queryParamCodec.index(), fallbackValue: 0 },
    },
  },
  function* ({ patch, state }) {
    yield* craftMethod('search', (q: string) => patch({ q, page: 0 }));
    yield* craftMethod('choose', function* (category: string) {
      // Re-cliquer la catégorie active n'ajoute pas d'entrée d'historique.
      if ((yield* state()).category === category) return;
      yield* patch({ category, page: 0 }, { history: 'push' });
    });
    yield* craftMethod('goToPage', (page: number) =>
      patch({ page }, { history: 'push' }),
    );
  },
);
