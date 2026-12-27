// @vitest-environment jsdom
import { expect, expectTypeOf, it } from 'vitest';
import { expectRouteToSettle, renderCraftComponent } from '@craft-ts/component';
import type { ComponentDepsOf } from '@craft-ts/core';
import { demoRoutes } from '../../app.routes';
import { genericTableDemo } from './generic-table-demo';

it('provides all the dependencies of the generic tables locally', () => {
  expectTypeOf<
    keyof ComponentDepsOf<typeof genericTableDemo>['missingProvider']
  >().toEqualTypeOf<never>();
});

it('settles once opened', async () => {
  await expectRouteToSettle(demoRoutes.toRoutes(), '/generic-table');
});

it('hands back the row picked in each table, with its own type', async () => {
  const rendered = await renderCraftComponent(genericTableDemo);
  try {
    const tableOf = (name: string) =>
      rendered.element.querySelector(`[data-table="${name}"]`)!;
    const text = (testId: string) =>
      rendered.element.querySelector(`[data-testid="${testId}"]`)?.textContent;
    const pick = (name: string, index: number) =>
      tableOf(name).querySelectorAll('button')[index]!.click();

    expect(tableOf('people').querySelector('caption')?.textContent).toBe(
      'People',
    );
    expect(tableOf('products').querySelector('caption')?.textContent).toBe(
      'Products',
    );

    pick('people', 1);
    pick('products', 0);
    await rendered.flush();

    expect(text('picked-role')).toBe('Rear admiral');
    expect(text('picked-price')).toBe('120');
  } finally {
    rendered.destroy();
  }
});
