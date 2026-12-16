import { contentCases, visualMatrix } from '@craft-ts/style-testing';
import {
  schemaCases,
  toContentCases,
} from '@craft-ts/style-testing/schema-cases';
import { listPublicProducts } from '../products/public-products.fn-serveur';
import { availability, demoPage } from './demo.style';

it('crosses every availability of the contract into the visual matrix', () => {
  // Declared above, but a contract types `output` as possibly absent.
  const output = listPublicProducts.contract.output!;
  const { cases, coverage } = schemaCases(output, {
    bind: { '[].available': availability },
  });
  const scenarios = contentCases(visualMatrix(demoPage), toContentCases(cases));

  expect(coverage).toEqual({ gaps: [], branchGaps: [], unboundLiterals: [] });
  expect(scenarios.map(({ content }) => content)).toEqual(
    expect.arrayContaining(['[].available=true', '[].available=false']),
  );
});
