import {
  aside,
  craftComponent,
  fieldset,
  forNode,
  heading,
  input,
  label,
  legend,
  option,
  select,
  span,
} from '@craft-ts/component';
import { deepYieldable } from '@craft-ts/core';
import { eventValue } from './dom-events';
import { LANGUAGES } from './github';
import { IssueSearch } from './issue-search';
import { search } from './issue-search.style';

const stateChoices = deepYieldable(IssueSearch.filters.stateChoices);
const labelChoices = deepYieldable(IssueSearch.filters.labelChoices);

/** Upstream `FilterPanel.tsx`, in the `AppShell` navbar. */
export const FilterPanel = craftComponent('FilterPanel', () =>
  aside({ class: search.panel, 'aria-labelledby': 'filters-heading' }, [
    heading({ id: 'filters-heading', class: search.panelTitle }, 'Filters'),
    fieldset({ class: search.fieldset }, [
      legend({ class: search.legend }, 'State'),
      forNode(stateChoices, { track: (choice) => choice.value }, (choice) =>
        label({ class: search.choice }, [
          input('issueState', {
            type: 'radio',
            name: 'issue-state',
            value: choice.value,
            checked: choice.checked,
            *change(event: Event) {
              yield* IssueSearch.filters.setState(eventValue(event));
            },
          }),
          span({}, choice.text),
        ]),
      ),
    ]),
    fieldset({ class: search.fieldset }, [
      legend({ class: search.legend }, 'Labels'),
      forNode(labelChoices, { track: (choice) => choice.name }, (choice) =>
        label({ class: search.choice }, [
          input('issueLabel', {
            type: 'checkbox',
            value: choice.name,
            checked: choice.checked,
            *change(event: Event) {
              yield* IssueSearch.filters.toggleLabel(eventValue(event));
            },
          }),
          span({}, choice.name),
        ]),
      ),
    ]),
    label({ class: search.field, htmlFor: 'issue-language' }, [
      span({ class: search.accentLabel }, 'Language'),
      select(
        'issueLanguage',
        {
          id: 'issue-language',
          class: search.control,
          value: IssueSearch.filters.language,
          *change(event: Event) {
            yield* IssueSearch.filters.setLanguage(eventValue(event));
          },
        },
        [
          option({ value: '' }, 'Select language'),
          ...LANGUAGES.map((language) => option({ value: language }, language)),
        ],
      ),
    ]),
    label({ class: search.field, htmlFor: 'issue-author' }, [
      span({ class: search.accentLabel }, 'Author'),
      input('issueAuthor', {
        id: 'issue-author',
        class: search.control,
        placeholder: 'GitHub username',
        value: IssueSearch.filters.author,
        *input(event: Event) {
          yield* IssueSearch.filters.setAuthor(eventValue(event));
        },
      }),
    ]),
    label({ class: search.field, htmlFor: 'issue-assignee' }, [
      span({ class: search.accentLabel }, 'Assignee'),
      input('issueAssignee', {
        id: 'issue-assignee',
        class: search.control,
        placeholder: 'GitHub username',
        value: IssueSearch.filters.assignee,
        *input(event: Event) {
          yield* IssueSearch.filters.setAssignee(eventValue(event));
        },
      }),
    ]),
  ]),
);
