import { a, craftComponent, div, heading, p } from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { example } from '../../shared/example.style';

// Rendered by the route's `REPORT_EMPTY` handler instead of the slow page.
const EmptyReportComponent = craftComponent('EmptyReportComponent', () =>
  div({ class: example.alert, 'data-exampleAlert': 'warning' }, [
    heading({ class: example.subtitle }, 'No report today'),
    p('The report is empty, so the page is not shown.'),
    a('backLink', { href: '/slow-page' }, 'Back to the slow page').pipe(
      CraftRouterLink({ to: 'slow-page' }),
    ),
  ]),
);

export default EmptyReportComponent;
