import { craftComponent, div, heading, p } from '@craft-ts/component';
import { example } from '../../shared/example.style';

// Rendered by the route's `REPORT_EMPTY` handler instead of the slow page.
const EmptyReportComponent = craftComponent('EmptyReportComponent', () =>
  div({ class: example.alert, 'data-exampleAlert': 'warning' }, [
    heading({ class: example.subtitle }, 'No report today'),
    p(
      'The report is empty, so the page is not shown. Clear the cache and visit again to generate another one.',
    ),
  ]),
);

export default EmptyReportComponent;
