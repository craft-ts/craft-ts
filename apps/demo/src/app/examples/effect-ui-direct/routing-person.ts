/**
 * Effect UI "Routing", one person: the detail behind `/people/:personId`.
 *
 * Effect UI decodes `personId` as an `Int` in the route and looks the person
 * up in `view`, with a "not found" branch. Craft keeps the same branch, but
 * the id is read from the `pathParams` primitive the route provides.
 */
import {
  a,
  craftComponent,
  h,
  heading,
  matchNode,
  p,
  section,
} from '@craft-ts/component';
import {
  craftComputed,
  craftService,
  CraftRouterLink,
} from '@craft-ts/core';
import { example } from '../shared/example.style';
import { findPerson } from '../effect-ui/routing-domain';
import { DirectPersonIdPathParams } from './routing-people.route';

export const { DirectPersonView, provideDirectPersonView } = craftService(
  { name: 'directPersonView', providedIn: 'toProvide' },
  function* () {
    const personId = yield* DirectPersonIdPathParams();
    yield* craftComputed('lookup', function* () {
      const id = yield* personId();
      const person = findPerson(Number(id));
      return person === undefined
        ? { found: 'no', id, name: '', role: '' }
        : { found: 'yes', id, name: person.name, role: person.role };
    });
  },
);

const DirectPerson = craftComponent(
  'DirectPerson',
  { providers: [provideDirectPersonView()] },
  () =>
    section({ class: example.card, 'data-testid': 'direct-person' }, [
      a('direct-back-to-people', { href: '/effect-ui-direct/people' }, '← Back to People').pipe(
        CraftRouterLink(function* () {
          return { to: 'effect-ui-direct/people' };
        }),
      ),
      matchNode.exhaustive(DirectPersonView.lookup, 'found', {
        no: (missing) => [
          heading({ class: example.title }, 'Person not found'),
          p(['No person found with ID: ', missing.id]),
        ],
        yes: (person) => [
          heading({ class: example.title }, person.name),
          h('dl', { class: example.definitions }, [
            h('dt', { class: example.term }, 'ID'),
            h('dd', { class: example.definition }, person.id),
            h('dt', { class: example.term }, 'Role'),
            h('dd', { class: example.definition }, person.role),
          ]),
        ],
      }),
    ]),
);

export default DirectPerson;
