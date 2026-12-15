import { craftComponent, div, p, heading, a } from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { example } from '../../shared/example.style';
import { SlowReport } from './slow-report';

const SlowPageComponent = craftComponent('SlowPageComponent', () =>
  div({ class: example.alert, 'data-exampleAlert': 'success' }, [
    heading({ class: example.subtitle }, '✅ Slow page loaded'),
    p(
      'The slow guard finished and the route held on the report. This component was mounted only after both settled.',
    ),
    {
      kind: 'element',
      tag: 'dl',
      props: { class: example.definitions },
      children: [
        {
          kind: 'element',
          tag: 'dt',
          props: { class: example.term },
          children: 'Report generated at',
        },
        {
          kind: 'element',
          tag: 'dd',
          props: { class: example.definition },
          // The route's `holdUntil` names this very query: it is already settled
          // when the page mounts, so this read never suspends.
          children: function* () {
            return (yield* SlowReport.slowReport.settledValue()).generatedAt;
          },
        },
        {
          kind: 'element',
          tag: 'dt',
          props: { class: example.term },
          children: 'Total users',
        },
        {
          kind: 'element',
          tag: 'dd',
          props: { class: example.definition },
          children: function* () {
            return String(
              (yield* SlowReport.slowReport.settledValue()).totalUsers,
            );
          },
        },
      ],
    },
    a(
      'quietLink',
      { href: '/slow-page/quiet' },
      'See a quiet day (empty report)',
    ).pipe(CraftRouterLink({ to: 'slow-page/quiet' })),
  ]),
);

export default SlowPageComponent;
