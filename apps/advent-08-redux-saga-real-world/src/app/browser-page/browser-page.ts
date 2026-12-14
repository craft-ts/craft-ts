import {
  a,
  aside,
  craftComponent,
  div,
  header,
  heading,
  headingSection,
  ifNode,
  li,
  main,
  p,
  safeUrl,
  section,
  span,
  ul,
  withProviders,
} from '@craft-ts/component';
import { browser } from './browser.style';
import { ErrorBanner } from './error-banner';
import { ExploreForm } from './explore-form';
import { GithubBrowser, provideGithubBrowser } from './github-browser';
import { JournalPanel } from './journal-panel';
import { ProfileCard } from './profile-card';
import { ResultList } from './result-list';

const SOURCE_URL =
  'https://github.com/redux-saga/redux-saga/tree/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world';

const MAPPING = [
  {
    upstream: 'state.entities + normalizr + merge()',
    port: 'state cache : entities fusionnées (mergeEntities)',
  },
  {
    upstream: 'select + requiredFields.some(!hasOwnProperty)',
    port: 'params de query : needsDetail / needsPage',
  },
  {
    upstream: 'fork(loadUser) + fork(loadStarred)',
    port: 'deux query en parallèle (details, pages)',
  },
  {
    upstream: 'paginate({ types, mapActionToKey })',
    port: 'state cache.lists : une entrée par liste',
  },
  {
    upstream: 'LOAD_MORE_STARRED',
    port: 'cache.loadMore → page suivante demandée',
  },
  {
    upstream: 'errorMessage + RESET_ERROR_MESSAGE',
    port: 'cache.errorMessage + cache.dismiss',
  },
];

/** Upstream `root.jsx` + the `user` / `repo` routes. */
export const BrowserPage = craftComponent('BrowserPage', () =>
  main({ class: browser.root }, [
    header({ class: browser.masthead }, [
      p({ class: browser.eyebrow }, 'Avent CraftTS / 08'),
      p({ class: browser.eyebrow }, '14 déc. 2026'),
    ]),
    section({ class: browser.intro }, [
      p({ class: browser.accentLabel }, 'Redux-Saga → CraftTS'),
      heading({ class: browser.title }, 'GitHub browser'),
      p(
        { class: browser.lede },
        'L’exemple « real-world » de Redux-Saga : un utilisateur, ses dépôts favoris, un dépôt, ses contributeurs. Chaque page ne charge que ce que le cache n’a pas : un utilisateur connu seulement par une liste (login + avatar) est complété, un profil déjà complet n’est jamais redemandé. Le journal de droite liste chaque requête partie : revenir sur une page déjà vue n’y ajoute aucune ligne.',
      ),
    ]),
    div(
      { class: browser.workbench },
      headingSection([
        section({ class: browser.panel, 'aria-label': 'Navigateur' }, [
          ExploreForm(),
          ErrorBanner(),
          ifNode('headline', GithubBrowser.hasHeadline, () =>
            heading(
              { class: browser.panelTitle, 'data-testid': 'headline' },
              GithubBrowser.headlineText,
            ),
          ),
          ifNode('ready', GithubBrowser.isReady, () => [
            ProfileCard(),
            ResultList(),
          ]),
        ]),
        aside({ class: browser.panel, 'aria-label': 'Inspecteur' }, [
          JournalPanel(),
          p({ class: browser.accentLabel }, 'Amont → portage'),
          ul(
            { class: browser.mapping },
            MAPPING.map(({ upstream, port }) =>
              li({ class: browser.mappingRow }, [
                span({ class: browser.code }, upstream),
                ' → ',
                span({ class: browser.code }, port),
              ]),
            ),
          ),
          a(
            'openUpstreamSaga',
            {
              class: browser.source,
              href: safeUrl(SOURCE_URL),
              'data-navigation': 'external',
            },
            'Exemple officiel Redux-Saga ↗',
          ),
        ]),
      ]),
    ),
  ]),
).pipe(withProviders(() => [provideGithubBrowser()]));
