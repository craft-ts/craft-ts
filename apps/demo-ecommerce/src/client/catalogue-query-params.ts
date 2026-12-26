import { craftMethod, queryParamCodec, queryParams } from '@craft-ts/core';

/**
 * Les filtres du catalogue vivent dans l'URL : un lien se partage, un
 * rechargement les retrouve. La frappe remplace l'entrée d'historique courante ;
 * le choix d'une catégorie en ajoute une, que le bouton Retour défait.
 */
export const catalogueQueryParams = queryParams(
  'catalogue',
  {
    state: {
      q: { codec: queryParamCodec.string(), fallbackValue: '' },
      category: { codec: queryParamCodec.string(), fallbackValue: 'all' },
    },
  },
  function* ({ patch, state }) {
    yield* craftMethod('search', (q: string) => patch({ q }));
    yield* craftMethod('choose', function* (category: string) {
      // Re-cliquer la catégorie active n'ajoute pas d'entrée d'historique.
      if ((yield* state()).category === category) return;
      yield* patch({ category }, { history: 'push' });
    });
  },
);
