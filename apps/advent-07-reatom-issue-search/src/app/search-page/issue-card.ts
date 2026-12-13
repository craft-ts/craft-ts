import {
  a,
  article,
  button,
  craftComponent,
  div,
  forNode,
  header,
  img,
  p,
  safeResourceUrl,
  safeUrl,
  span,
  type Input,
} from '@craft-ts/component';
import type { IssueView } from './github';
import { IssueSearch } from './issue-search';
import { search } from './issue-search.style';

/** Upstream `IssueCard.tsx`. */
export const IssueCard = craftComponent(
  'IssueCard',
  (props: { readonly issue: Input<IssueView> }) =>
    article({ class: search.card, 'data-testid': 'issue-card' }, [
      header({ class: search.cardHeader }, [
        div({ class: search.author }, [
          img({
            class: search.avatar,
            width: 24,
            height: 24,
            *src() {
              return safeResourceUrl((yield* props.issue()).avatarUrl);
            },
            *alt() {
              return (yield* props.issue()).login;
            },
          }),
          span({ class: search.code }, function* () {
            return (yield* props.issue()).login;
          }),
        ]),
        span({ class: search.badge }, function* () {
          return (yield* props.issue()).state;
        }),
      ]),
      // Upstream: an `Anchor component="button"` that calls
      // `navigation.navigateToIssueDetail(String(issue.number))`.
      button(
        'openIssue',
        {
          type: 'button',
          class: search.cardTitle,
          *click() {
            yield* IssueSearch.navigation.open((yield* props.issue()).number);
          },
        },
        function* () {
          return (yield* props.issue()).title;
        },
      ),
      p({ class: search.copy }, function* () {
        return (yield* props.issue()).body.slice(0, 160);
      }),
      div(
        { class: search.labels },
        forNode(
          function* () {
            return (yield* props.issue()).labels;
          },
          { track: (name) => name },
          (name) => span({ class: search.badge }, name),
        ),
      ),
      div({ class: search.meta }, [
        span({}, function* () {
          return (yield* props.issue()).repository;
        }),
        a(
          'viewOnGitHub',
          {
            class: search.source,
            'data-navigation': 'external',
            *href() {
              return safeUrl((yield* props.issue()).htmlUrl);
            },
          },
          'View on GitHub',
        ),
      ]),
    ]),
);
