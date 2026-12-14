import {
  button,
  craftComponent,
  div,
  form,
  input,
  label,
  p,
  span,
} from '@craft-ts/component';
import { browser } from './browser.style';
import { submittedField } from './dom-events';
import { GithubBrowser } from './github-browser';

/**
 * Upstream `Explore.jsx`: "Type a username or repo full name and hit 'Go'".
 * The field shows the page on screen (upstream keys it by the address so it
 * resets after each navigation); Enter and the button both submit the form.
 */
export const ExploreForm = craftComponent('ExploreForm', () =>
  form(
    'exploreForm',
    {
      class: browser.panel,
      'aria-label': 'Explore',
      *submit(event: Event) {
        event.preventDefault();
        yield* GithubBrowser.explore.submit(submittedField(event, 'target'));
      },
    },
    [
      p(
        { class: browser.copy },
        'Type a username or repo full name and hit ‘Go’:',
      ),
      div({ class: browser.bar }, [
        label({ class: browser.field, htmlFor: 'explore-target' }, [
          span({ class: browser.accentLabel }, 'User or repo'),
          input('exploreTarget', {
            id: 'explore-target',
            name: 'target',
            class: browser.control,
            placeholder: 'gaearon  or  facebook/react',
            autocomplete: 'off',
            value: GithubBrowser.explore.target,
          }),
        ]),
        button('go', { type: 'submit', class: browser.button }, 'Go!'),
      ]),
    ],
  ),
);
