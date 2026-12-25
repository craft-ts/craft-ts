import {
  a,
  CraftRouterOutlet,
  craftComponent,
  div,
  main,
  nav,
  span,
} from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { appTheme } from './ui/ui.style';
import { shell } from './app.style';

export const App = craftComponent('App', () =>
  div({ class: [appTheme.root, shell.root] }, [
    nav({ class: shell.nav }, [
      a('home', { class: shell.link, 'aria-label': 'Home' }, 'Home').pipe(
        CraftRouterLink({ to: '' }),
      ),
      a(
        'services',
        { class: shell.link, 'aria-label': 'Services' },
        'Services',
      ).pipe(CraftRouterLink({ to: 'services' })),
      a('about', { class: shell.link, 'aria-label': 'About' }, 'About').pipe(
        CraftRouterLink({ to: 'about' }),
      ),
      a('tasks', { class: shell.link, 'aria-label': 'Tasks' }, 'Tasks').pipe(
        CraftRouterLink({ to: 'tasks' }),
      ),

      span({ class: shell.badge }, 'Experimental · feedback welcome'),
    ]),
    main({ class: shell.main }, CraftRouterOutlet()),
  ]),
);
