// @vitest-environment jsdom
import {
  withProviders,
  craftSignal as signal,
  craftExpose,
  type CraftServiceInput,
} from '@craft-ts/core';
import { beforeEach, describe, expect, expectTypeOf, it } from 'vitest';
import { craftService, craftUse, overrideService } from '@craft-ts/core';
import { setupCraftServiceTestingByRegister } from '@craft-ts/core/testing';
import { craftComponent } from './component';
import { craftDirective } from './directive';
import { div, button, input, label, p, span } from './hyperscript';
import { ifNode } from './if-node';
import { forNode } from './for-node';
import { markYieldableValue } from '@craft-ts/core';
import {
  renderCraftComponent,
  renderCraftComponentOnTestHost,
  setupCraftComponentTemplateTest,
  setupCraftDirectiveTemplateTest,
} from './testing';
import type { Input } from './types';
import type { NamedYieldableValue } from '@craft-ts/core';
import type { LocatorContentNamesFor } from './locator';

describe('Craft component and directive testing utilities', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('lets each render declare its own component of a given name', async () => {
    const first = craftComponent('Host', () => div({}, 'first'));
    const second = craftComponent('Host', () => div({}, 'second'));

    const one = await renderCraftComponent(first);
    const two = await renderCraftComponent(second);
    const three = await renderCraftComponentOnTestHost(first);
    const four = await setupCraftComponentTemplateTest.byRegister(
      craftComponent('Host', () => div({}, 'template')),
      { inputs: {}, register: {} },
    );

    expect(two.element.textContent).toBe('second');
    expect(four.element.textContent).toBe('template');
    four.destroy();
    one.destroy();
    two.destroy();
    three.destroy();
  });

  it('still refuses two components of one name in the same render', async () => {
    const first = craftComponent('Twin', () => div({}, 'first'));
    const second = craftComponent('Twin', () => div({}, 'second'));
    const parent = craftComponent('TwinParent', () =>
      div({}, [first(), second()]),
    );

    await expect(renderCraftComponent(parent)).rejects.toThrow(/already used/);
  });

  it('tests the service a component provides, on its own', async () => {
    const { LogicDependency } = craftService(
      { name: 'LogicDependency', providedIn: 'global' },
      function* () {
        yield* craftExpose('value', 'real');
      },
    );
    const { LogicTestView, provideLogicTestView } = craftService(
      { name: 'logicTestView', providedIn: 'toProvide' },
      function* (inputs: {
        readonly $provided: { readonly label: CraftServiceInput<string> };
      }) {
        const { label } = inputs.$provided;

        const dependency = yield* LogicDependency();
        yield* craftExpose('label', label);
        yield* craftExpose('dependency', dependency);
      },
    );

    const { sut, injector } = await setupCraftServiceTestingByRegister(
      LogicTestView,
      {
        logicTestView: provideLogicTestView({
          label: function* () {
            return 'logic';
          } as Input<string>,
        }),
        LogicDependency: 'real',
      },
    );

    expect(craftUse(sut.label())).toBe('logic');
    expect(sut.dependency.value).toBe('real');
    injector.destroy();
  });

  it('tests a template against a mocked service and mocked child services', async () => {
    const { ChildDependency } = craftService(
      { name: 'ChildDependency', providedIn: 'function' },
      function* () {
        yield* craftExpose('label', 'child');
      },
    );
    const { TemplateChildView, provideTemplateChildView } = craftService(
      { name: 'templateChildView', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('dependency', yield* ChildDependency());
      },
    );

    const child = craftComponent('templateChild', function* () {
      const { dependency } = yield* TemplateChildView();
      return span(dependency.label);
    }).pipe(withProviders(() => [provideTemplateChildView()]));
    const { TemplateTestView, provideTemplateTestView } = craftService(
      { name: 'templateTestView', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('label', 'real label');
      },
    );

    const component = craftComponent('templateTestComponent', function* () {
      const { label } = yield* TemplateTestView();
      return div({ class: 'template-root' }, [p(label), child()]);
    }).pipe(withProviders(() => [provideTemplateTestView()]));

    const result = await setupCraftComponentTemplateTest.byRegister(component, {
      inputs: {},
      register: {
        // The component's own service is what a template test replaces now.
        templateTestView: { label: 'mocked label' },
        ChildDependency: { label: 'mock child' },
        templateChildView: 'provided',
      },
    });
    expect(result.nativeElement.textContent).toContain('mocked label');
    expect(result.nativeElement.textContent).toContain('mock child');
    expect(result.nativeElement.querySelector('.template-root')).not.toBeNull();
    result.destroy();
    expect(result.nativeElement.textContent).toBe('');
  });

  it('finds controls by role and accessible name', async () => {
    const { RoleLocatorPageView, provideRoleLocatorPageView } = craftService(
      { name: 'roleLocatorPageView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const Page = craftComponent('roleLocatorPage', function* () {
      yield* RoleLocatorPageView();
      return [
        label({ htmlFor: 'email' }, 'Email'),
        input({ id: 'email', type: 'email' }),
        label({ htmlFor: 'save-button' }, 'Save'),
        button({ id: 'save-button', type: 'button' }, 'Save'),
        button({ type: 'button' }, 'Cancel'),
      ];
    }).pipe(withProviders(() => [provideRoleLocatorPageView()]));
    const result = await setupCraftComponentTemplateTest(Page, {
      inputs: {},
      register: { roleLocatorPageView: 'provided' },
    });
    expect(result.getByRole('button', { name: 'Save' }).textContent).toBe(
      'Save',
    );
    expect(result.getByRole('button', { name: /Save/g }).textContent).toBe(
      'Save',
    );
    expect(result.getByLabel('Email').id).toBe('email');
    expect(result.getByLabel('Save').id).toBe('save-button');
    expect(result.queryByRole('button', { name: 'Missing' })).toBeUndefined();
    expect(() => result.getByRole('button', { name: 'Missing' })).toThrow(
      /Unable to find role "button" with name "Missing"/,
    );
    result.destroy();
  });

  it('locates statically identified elements with inferred DOM types', async () => {
    const { LocatorChildView, provideLocatorChildView } = craftService(
      { name: 'locatorChildView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const child = craftComponent('locatorChild', function* () {
      yield* LocatorChildView();
      return button({ class: 'child', 'data-testid': 'child' }, 'Child');
    }).pipe(withProviders(() => [provideLocatorChildView()]));
    const { LocatorView, provideLocatorView } = craftService(
      { name: 'locatorView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const component = craftComponent('locatorComponent', function* () {
      yield* LocatorView();
      return div([
        button({ class: 'save primary', 'data-testid': 'save' }, 'Save'),
        input({ attrs: { 'aria-label': 'Search' } }),
        child(),
      ]);
    }).pipe(withProviders(() => [provideLocatorView()]));

    const result = await setupCraftComponentTemplateTest.byRegister(component, {
      inputs: {},
      register: { locatorView: 'provided', locatorChildView: 'provided' },
    });

    const save = result.locator('button', { class: 'save' });
    const saveByAttribute = result.locator('button', {
      'data-testid': 'save',
    });
    const search = result.locator('input', { 'aria-label': 'Search' });
    const childButton = result.locator('button', { class: 'child' });
    expectTypeOf(save).toEqualTypeOf<HTMLButtonElement>();
    expectTypeOf(saveByAttribute).toEqualTypeOf<HTMLButtonElement>();
    expectTypeOf(search).toEqualTypeOf<HTMLInputElement>();
    expectTypeOf(childButton).toEqualTypeOf<HTMLButtonElement>();
    expect(save.textContent).toBe('Save');
    expect(search.getAttribute('aria-label')).toBe('Search');
    expect(childButton.textContent).toBe('Child');

    result.destroy();
  });

  it('locates an element by the brand of its direct rendered content', async () => {
    const rawBrandedStatus = signal('Saved');
    const brandedStatus = markYieldableValue(
      rawBrandedStatus,
      'brandedStatus',
    ) as NamedYieldableValue<'brandedStatus', typeof rawBrandedStatus>;
    const { BrandedContentLocatorView, provideBrandedContentLocatorView } =
      craftService(
        { name: 'brandedContentLocatorView', providedIn: 'toProvide' },
        function* () {
          yield* craftExpose('brandedStatus', brandedStatus);
        },
      );

    const component = craftComponent(
      'brandedContentLocatorComponent',
      function* () {
        const { brandedStatus } = yield* BrandedContentLocatorView();
        return div([span(brandedStatus)]);
      },
    ).pipe(withProviders(() => [provideBrandedContentLocatorView()]));

    const result = await setupCraftComponentTemplateTest.byRegister(component, {
      inputs: { brandedStatus },
      register: { brandedContentLocatorView: 'provided' },
    });

    expectTypeOf<typeof brandedStatus>().toMatchTypeOf<
      NamedYieldableValue<'brandedStatus', unknown>
    >();
    expectTypeOf<
      LocatorContentNamesFor<typeof component, 'span'>
    >().toEqualTypeOf<'brandedStatus'>();
    const brandedStatusElement = result.locator('span', {
      content: 'brandedStatus',
    });
    expectTypeOf(brandedStatusElement).toEqualTypeOf<HTMLSpanElement>();
    expect(brandedStatusElement.textContent).toBe('Saved');

    brandedStatus.set('Updated');
    result.updateInputs({ brandedStatus });
    result.detectChanges();
    expect(result.locator('span', { content: 'brandedStatus' })).toBe(
      brandedStatusElement,
    );
    expect(brandedStatusElement.textContent).toBe('Updated');

    // This branch exists only to assert the type error for an unrendered brand.

    if (false) {
      // @ts-expect-error the content brand is not rendered by this template
      result.locator('span', { content: 'missing' });
    }
    result.destroy();
  });

  it('returns an optional branded-content locator under a condition', async () => {
    const rawVisible = signal(true);
    const rawBrandedStatus = signal('Visible');
    const visible = markYieldableValue(
      rawVisible,
      'visible',
    ) as NamedYieldableValue<'visible', typeof rawVisible>;
    const brandedStatus = markYieldableValue(
      rawBrandedStatus,
      'brandedStatus',
    ) as NamedYieldableValue<'brandedStatus', typeof rawBrandedStatus>;
    const {
      ConditionalBrandedContentLocatorView,
      provideConditionalBrandedContentLocatorView,
    } = craftService(
      { name: 'conditionalBrandedContentLocatorView', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('visible', visible);
        yield* craftExpose('brandedStatus', brandedStatus);
      },
    );

    const component = craftComponent(
      'conditionalBrandedContentLocatorComponent',
      function* () {
        const { visible, brandedStatus } =
          yield* ConditionalBrandedContentLocatorView();
        return ifNode(
          visible,
          () => span(brandedStatus),
          () => p('Hidden'),
        );
      },
    ).pipe(
      withProviders(() => [provideConditionalBrandedContentLocatorView()]),
    );

    const result = await setupCraftComponentTemplateTest.byRegister(component, {
      inputs: { visible, brandedStatus },
      register: { conditionalBrandedContentLocatorView: 'provided' },
    });
    const visibleElement = result.locator('span', {
      content: 'brandedStatus',
    });
    expectTypeOf(visibleElement).toEqualTypeOf<HTMLSpanElement | undefined>();
    expect(visibleElement?.textContent).toBe('Visible');

    visible.set(false);
    result.updateInputs({ visible, brandedStatus });
    result.detectChanges();
    expect(
      result.locator('span', { content: 'brandedStatus' }),
    ).toBeUndefined();
    result.destroy();
  });

  it('returns an optional locator for conditional elements and refreshes it', async () => {
    const { ConditionalLocatorView, provideConditionalLocatorView } =
      craftService(
        { name: 'conditionalLocatorView', providedIn: 'toProvide' },
        function* () {
          yield* craftExpose('visible', initialVisible);
        },
      );

    const initialVisible = markYieldableValue(signal(true), 'visible');
    const component = craftComponent(
      'conditionalLocatorComponent',
      function* () {
        const { visible }: { visible: any } = yield* ConditionalLocatorView();
        return ifNode(
          visible,
          () => button({ class: 'conditional' }, 'Conditional'),
          () => p('Hidden'),
        );
      },
    ).pipe(withProviders(() => [provideConditionalLocatorView()]));

    const result = await setupCraftComponentTemplateTest.byRegister(component, {
      inputs: { visible: initialVisible },
      register: { conditionalLocatorView: 'provided' },
    });
    const conditional = result.locator('button', { class: 'conditional' });
    expect(conditional?.textContent).toBe('Conditional');

    initialVisible.set(false);
    result.updateInputs({ visible: initialVisible });
    result.detectChanges();
    expect(result.locator('button', { class: 'conditional' })).toBeUndefined();
    result.destroy();
  });

  it('rejects statically repeated targets in the singular locator API', async () => {
    const { AmbiguousLocatorView, provideAmbiguousLocatorView } = craftService(
      { name: 'ambiguousLocatorView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const component = craftComponent('ambiguousLocatorComponent', function* () {
      yield* AmbiguousLocatorView();
      return div([
        button({ class: 'duplicate' }, 'One'),
        button({ class: 'duplicate' }, 'Two'),
      ]);
    }).pipe(withProviders(() => [provideAmbiguousLocatorView()]));
    const result = await setupCraftComponentTemplateTest.byRegister(component, {
      inputs: {},
      register: { ambiguousLocatorView: 'provided' },
    });

    expect(() =>
      (result.locator as (...args: any[]) => unknown)('button', {
        class: 'duplicate',
      }),
    ).toThrow(/exactly one/);
    result.destroy();
  });

  it('rejects targets rendered by each as potentially repeated', async () => {
    const { EachLocatorView, provideEachLocatorView } = craftService(
      { name: 'eachLocatorView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const component = craftComponent('eachLocatorComponent', function* () {
      yield* EachLocatorView();
      return forNode(
        [{ id: 1 }, { id: 2 }],
        { track: (item: { id: number }) => item.id },
        () => button({ class: 'row' }, 'Row'),
      );
    }).pipe(withProviders(() => [provideEachLocatorView()]));

    const result = await setupCraftComponentTemplateTest.byRegister(component, {
      inputs: {},
      register: { eachLocatorView: 'provided' },
    });
    expect(() => result.locator('button', { class: 'row' })).toThrow(
      /exactly one/,
    );
    result.destroy();
  });

  it('replaces a service member for the components a directive is piped on', async () => {
    const { DirectiveCounter, provideDirectiveCounter } = craftService(
      { name: 'directiveCounter', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('label', 'base');
      },
    );

    const component = craftComponent('directiveServiceComponent', function* () {
      const counter = yield* DirectiveCounter();
      return p(counter.label);
    }).pipe(withProviders(() => [provideDirectiveCounter()]));

    const decorated = component.pipe(
      craftDirective(
        'labelled',
        {},
        {
          service: overrideService(DirectiveCounter, (base) => ({
            ...base,
            label: `${base.label} + directive`,
          })),
        },
      ),
    );

    const result = await renderCraftComponent(decorated as never);
    expect(result.nativeElement.textContent).toBe('base + directive');
    result.destroy();
  });

  it('mounts directive templates and supports input updates', async () => {
    const directive = craftDirective(
      'conditionalTestDirective',
      {},
      {
        template:
          (baseTemplate) => (inputs: { readonly visible: Input<boolean> }) =>
            craftUse(inputs.visible()) ? baseTemplate(inputs) : p('hidden'),
      },
    );
    const baseTemplate = (_inputs: { readonly visible: Input<boolean> }) =>
      div({ class: 'directive-root' }, 'visible');

    const result = await setupCraftDirectiveTemplateTest.byRegister(directive, {
      baseTemplate,
      inputs: {
        visible: function* () {
          return true;
        },
      } as { readonly visible: Input<boolean> },
      register: {},
    });

    expect(result.nativeElement.textContent).toBe('visible');
    result.updateInputs({
      visible: function* () {
        return false;
      },
    } as { readonly visible: Input<boolean> });
    expect(result.nativeElement.textContent).toBe('hidden');
    result.destroy();
  });
});
