import {
  a,
  asyncStateNode,
  craftComponent,
  div,
  h,
  heading,
  noFeedback,
  p,
} from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { example } from '../../shared/example.style';
import { SlowReport } from './slow-report';

const SlowPageComponent = craftComponent('SlowPageComponent', () =>
  div({ class: example.alert, 'data-exampleAlert': 'success' }, [
    heading({ class: example.subtitle }, '✅ Slow page loaded'),
    p(
      'The slow guard finished and the route held on the report. This component was mounted only after both settled.',
    ),
    asyncStateNode(SlowReport.slowReport, {
      busy: noFeedback('The route holds until the report is settled.'),
    }),
    h('dl', { class: example.definitions }, [
      h('dt', { class: example.term }, 'Report generated at'),
      // The route's `holdUntil` names this very query: it is already settled
      // when the page mounts, so this read never suspends.
      h('dd', { class: example.definition }, function* () {
        return (yield* SlowReport.slowReport.settledValue()).generatedAt;
      }),
      h('dt', { class: example.term }, 'Total users'),
      h('dd', { class: example.definition }, function* () {
        return String((yield* SlowReport.slowReport.settledValue()).totalUsers);
      }),
    ]),
    a(
      'quietLink',
      { href: '/slow-page/quiet' },
      'See a quiet day (empty report)',
    ).pipe(CraftRouterLink({ to: 'slow-page/quiet' })),
  ]),
);

export default SlowPageComponent;
