import { runCraftCleanups } from '../lifecycle';
import {
  effect,
  CraftInjector,
  isCraftDevMode,
  Renderer2,
  runInCraftContext,
  type Signal,
  untracked,
} from '../host/craft-compat';
import { REACTIVE_VALUE_TYPE, rawReactiveFacade } from '../reactive-read';
import { executeYieldable } from '../yieldable';
import {
  ɵinjectCraftNodeEffectFactoryIn,
  craftNodeDirective,
  type CraftCallbackYields,
  type CraftNodeDirective,
  type ɵCraftNodeDirectiveReadsCarrier,
  type CraftNodeEffectFactory,
} from '../craft-node-directive';
import {
  abstract,
  craftService,
  type CraftServiceProvider,
} from '../craft-service';
import type { CraftDomAdapter } from '../host/craft-dom';
import {
  imposeFieldState,
  releaseFieldState,
  type FieldStateAttribute,
} from './field-state-attributes';
import {
  ControlSyncer,
  CraftCheckboxControl,
  CraftField,
  CraftValueControl,
  isCraftField,
} from './craft-field';
import {
  ɵinjectCraftFieldExceptionBoundaryIn,
  CRAFT_FIELD_EXCEPTION_SOURCE,
  type CraftFieldExceptionSourceCarrier,
  type CraftFieldValidationCasesCarrier,
  type FieldValidationCasesOf,
} from './field-exception';

/**
 * Service a custom control provides to declare itself as a Craft form value
 * control and opt into `craftField` binding.
 *
 * @example
 * ```ts
 * export const MyControl = craftComponent('MyControl', () =>
 *   input('control', { type: 'text' }),
 * ).pipe(
 *   withProviders(() => [
 *     provideCraftFieldValueControl(() => ({ value: craftSignal('') })),
 *   ]),
 * );
 * ```
 */
const craftFieldValueControlService = craftService(
  {
    name: 'CraftFieldValueControl',
    providedIn: 'abstract',
  },
  abstract<CraftValueControl<unknown>>(),
) as unknown as {
  CraftFieldValueControl: unknown;
  CraftFieldValueControlRequirement: unknown;
  provideCraftFieldValueControl: <Value>(
    factory: () => CraftValueControl<Value>,
  ) => CraftServiceProvider;
  CRAFT_FIELD_VALUE_CONTROL_META_DATA: {
    inject(): CraftValueControl<unknown>;
  };
};
export const CraftFieldValueControl =
  craftFieldValueControlService.CraftFieldValueControl;
export const CraftFieldValueControlRequirement =
  craftFieldValueControlService.CraftFieldValueControlRequirement;
export const provideCraftFieldValueControl = <Value>(
  factory: () => CraftValueControl<Value>,
): CraftServiceProvider =>
  craftFieldValueControlService.provideCraftFieldValueControl(factory);
const injectCraftFieldValueControlIn = (
  injector: CraftInjector,
): CraftValueControl<unknown> | null => {
  try {
    return runInCraftContext(injector, () =>
      craftFieldValueControlService.CRAFT_FIELD_VALUE_CONTROL_META_DATA.inject(),
    );
  } catch {
    return null;
  }
};

/**
 * Token used by custom checkbox-style controls to declare themselves as Craft form checkbox controls.
 */
const craftFieldCheckboxControlService = craftService(
  {
    name: 'CraftFieldCheckboxControl',
    providedIn: 'abstract',
  },
  abstract<CraftCheckboxControl>(),
) as unknown as {
  CraftFieldCheckboxControl: unknown;
  CraftFieldCheckboxControlRequirement: unknown;
  provideCraftFieldCheckboxControl: (
    factory: () => CraftCheckboxControl,
  ) => CraftServiceProvider;
  CRAFT_FIELD_CHECKBOX_CONTROL_META_DATA: { inject(): CraftCheckboxControl };
};
export const CraftFieldCheckboxControl =
  craftFieldCheckboxControlService.CraftFieldCheckboxControl;
export const CraftFieldCheckboxControlRequirement =
  craftFieldCheckboxControlService.CraftFieldCheckboxControlRequirement;
export const provideCraftFieldCheckboxControl = (
  factory: () => CraftCheckboxControl,
): CraftServiceProvider =>
  craftFieldCheckboxControlService.provideCraftFieldCheckboxControl(factory);
const injectCraftFieldCheckboxControlIn = (
  injector: CraftInjector,
): CraftCheckboxControl | null => {
  try {
    return runInCraftContext(injector, () =>
      craftFieldCheckboxControlService.CRAFT_FIELD_CHECKBOX_CONTROL_META_DATA.inject(),
    );
  } catch {
    return null;
  }
};

type Strategy =
  | 'text'
  | 'numeric'
  | 'temporal'
  | 'checkbox'
  | 'radio'
  | 'select'
  | 'signal-value-control'
  | 'signal-checkbox-control'
  | 'unsupported';

const TEMPORAL_TYPES = new Set([
  'date',
  'datetime-local',
  'time',
  'month',
  'week',
]);
const NUMERIC_TYPES = new Set(['number', 'range']);

export class CraftFieldBinding<T> {
  private cleanupFns: Array<() => void> = [];
  private strategy: Strategy = 'unsupported';
  private readonly craftField = () =>
    rawReactiveFacade(this.field) as CraftField<T>;
  private readonly createEffect: CraftNodeEffectFactory;
  private readonly element: HTMLElement;
  private readonly renderer: CraftDomAdapter;
  private readonly injector: CraftInjector;
  private readonly field: Omit<CraftField<T>, 'ɵreads'>;
  private readonly customValueControl: CraftValueControl<unknown> | null;
  private readonly customCheckboxControl: CraftCheckboxControl | null;

  constructor(
    element: HTMLElement,
    renderer: CraftDomAdapter,
    injector: CraftInjector,
    field: Omit<CraftField<T>, 'ɵreads'>,
    customValueControl: CraftValueControl<unknown> | null = null,
    customCheckboxControl: CraftCheckboxControl | null = null,
    createEffect?: CraftNodeEffectFactory,
  ) {
    this.element = element;
    this.renderer = renderer;
    this.injector = injector;
    this.field = field;
    this.customValueControl = customValueControl;
    this.customCheckboxControl = customCheckboxControl;
    this.createEffect =
      createEffect ??
      ((_name, effectFn) => effect(effectFn, { injector: this.injector }));
  }

  mount(): void {
    const el = this.element;
    this.strategy = this.detectStrategy(el);

    switch (this.strategy) {
      case 'text':
        this.bindTextInput(el as HTMLInputElement | HTMLTextAreaElement);
        break;
      case 'numeric':
        this.bindNumericInput(el as HTMLInputElement);
        break;
      case 'temporal':
        this.bindTemporalInput(el as HTMLInputElement);
        break;
      case 'checkbox':
        this.bindCheckboxInput(el as HTMLInputElement);
        break;
      case 'radio':
        this.bindRadioInput(el as HTMLInputElement);
        break;
      case 'select':
        this.bindSelectInput(el as HTMLSelectElement);
        break;
      case 'signal-value-control':
        this.bindSignalValueControl();
        break;
      case 'signal-checkbox-control':
        this.bindSignalCheckboxControl();
        break;
      case 'unsupported':
      default:
        if (isCraftDevMode()) {
          console.warn(
            `[craftField] Unsupported host element <${(el as HTMLElement).tagName?.toLowerCase()}>. ` +
              'Provide CRAFT_FIELD_VALUE_CONTROL or CRAFT_FIELD_CHECKBOX_CONTROL on the host component to enable binding.',
          );
        }
        break;
    }

    this.bindStateAttributes(el);
  }

  destroy(): void {
    runCraftCleanups(this.cleanupFns.splice(0));
  }

  // ---------------------- Strategy detection ----------------------

  private detectStrategy(el: HTMLElement): Strategy {
    if (this.customCheckboxControl) return 'signal-checkbox-control';
    if (this.customValueControl) return 'signal-value-control';

    const tag = el.tagName?.toUpperCase();
    if (tag === 'TEXTAREA') return 'text';
    if (tag === 'SELECT') return 'select';
    if (tag === 'INPUT') {
      const type = this.inputType(el);
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (NUMERIC_TYPES.has(type)) return 'numeric';
      if (TEMPORAL_TYPES.has(type)) return 'temporal';
      return 'text';
    }
    return 'unsupported';
  }

  /**
   * The control's state goes through the renderer, never the element's own
   * DOM properties: a server render's element has none (no `type`, no
   * `required`...), and the renderer is what reflects a property into the
   * HTML the browser hydrates.
   */
  private inputType(el: HTMLElement): string {
    return (this.renderer.attributeOf(el, 'type') || 'text').toLowerCase();
  }

  // ---------------------- Common state attributes ----------------------

  private bindStateAttributes(el: HTMLElement): void {
    // What the field has no say on is the template's: see field-state-attributes.
    const held = new Set<FieldStateAttribute>();
    let initial = true;
    const share = (
      name: FieldStateAttribute,
      value: string | true | undefined,
    ): void => {
      if (value === undefined) {
        releaseFieldState(this.renderer, el, name, initial);
        held.delete(name);
      } else {
        imposeFieldState(this.renderer, el, name, value);
        held.add(name);
      }
    };
    const ref = this.createEffect('field-state-attributes', () => {
      const field = this.craftField();
      const isInput =
        el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT';

      share(
        isInput ? 'disabled' : 'aria-disabled',
        field.disabled() ? (isInput ? true : 'true') : undefined,
      );

      // Readonly (not on select)
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        share('readonly', field.readonly() || undefined);
      }

      // Required
      if (isInput) {
        share('required', field.required() || undefined);
      }

      // Pattern
      if (el.tagName === 'INPUT') {
        share('pattern', field.pattern()?.source);
      }

      // min/max — applies to numeric and temporal native inputs
      if (el.tagName === 'INPUT') {
        const inputType = this.inputType(el);
        const supportsMinMax =
          NUMERIC_TYPES.has(inputType) || TEMPORAL_TYPES.has(inputType);
        if (supportsMinMax) {
          const min = field.min();
          const max = field.max();
          share(
            'min',
            min === undefined ? undefined : formatMinMax(min, inputType),
          );
          share(
            'max',
            max === undefined ? undefined : formatMinMax(max, inputType),
          );
        }
      }

      // minLength/maxLength — text-style inputs only
      if (
        (el.tagName === 'INPUT' &&
          ['text', 'email', 'password', 'tel', 'url', 'search'].includes(
            this.inputType(el),
          )) ||
        el.tagName === 'TEXTAREA'
      ) {
        const length = (value: number | undefined) =>
          value !== undefined && value >= 0 ? String(value) : undefined;
        share('minlength', length(field.minLength()));
        share('maxlength', length(field.maxLength()));
      }
      initial = false;

      // Hidden warning
      if (field.hidden() && isCraftDevMode()) {
        console.warn(
          `[craftField] Field is marked hidden but is still rendered. Use @if (!field.hidden()) to remove it from the DOM.`,
        );
      }

      // Status CSS classes
      this.toggleClasses(el, {
        'craft-disabled': field.disabled(),
        'craft-readonly': field.readonly(),
        'craft-required': field.required(),
        'craft-invalid': field.invalid(),
        'craft-valid': field.valid(),
        'craft-pending': field.pending(),
        'craft-dirty': field.dirty(),
        'craft-pristine': !field.dirty(),
        'craft-touched': field.touched(),
        'craft-untouched': !field.touched(),
      });
    });

    this.cleanupFns.push(() => {
      ref.destroy();
      for (const name of held) releaseFieldState(this.renderer, el, name);
    });
  }

  /**
   * Adds or removes each class through the renderer, as `classList.toggle`
   * would: a server render's element has no `classList`, and writing the
   * `class` attribute through the same host API on both sides gives the
   * server HTML the classes the browser computes when it hydrates.
   */
  private toggleClasses(
    el: HTMLElement,
    classes: Readonly<Record<string, boolean>>,
  ): void {
    const current = this.renderer.attributeOf(el, 'class');
    let tokens = current?.split(/\s+/).filter(Boolean) ?? [];
    let changed = false;
    for (const [cls, on] of Object.entries(classes)) {
      if (tokens.includes(cls) === on) continue;
      tokens = on ? [...tokens, cls] : tokens.filter((token) => token !== cls);
      changed = true;
    }
    if (changed) this.renderer.setAttribute(el, 'class', tokens.join(' '));
  }

  // ---------------------- Strategy: text ----------------------

  private bindTextInput(el: HTMLInputElement | HTMLTextAreaElement): void {
    const field = this.craftField as () => CraftField<string>;

    const writeValue = (next: unknown) => {
      const str = next === null || next === undefined ? '' : String(next);
      if (el.value !== str) this.renderer.setProperty(el, 'value', str);
    };

    const syncer: ControlSyncer<unknown> = {
      writeValue,
      resync: () => writeValue(field().value()),
    };
    this.cleanupFns.push(
      field().ɵregisterControl(syncer as ControlSyncer<string>),
    );

    // Initial + reactive sync model -> UI
    const ref = this.createEffect('text-field-model-to-dom', () => {
      field().ɵresetTrigger();
      const v = field().value();
      untracked(() => writeValue(v));
    });
    this.cleanupFns.push(() => ref.destroy());

    // UI -> model
    const onInput = () => {
      (field().set as (v: unknown) => void)(el.value);
    };
    const onBlur = () => field().ɵmarkTouched();
    this.cleanupFns.push(
      this.renderer.listen(el, 'input', onInput),
      this.renderer.listen(el, 'blur', onBlur),
    );
  }

  // ---------------------- Strategy: numeric ----------------------

  private bindNumericInput(el: HTMLInputElement): void {
    const field = this.craftField as () => CraftField<number | string | null>;

    // An empty field says nothing of the type it holds: `''` is also what the
    // binding stores for a number while the text is only `-` or `1.`.
    let holdsText = false;
    const observe = (value: unknown) => {
      if (typeof value === 'number') holdsText = false;
      else if (typeof value === 'string' && value !== '') holdsText = true;
    };
    const initial = untracked(() => field().value());
    holdsText = typeof initial === 'string';

    const writeValue = (next: unknown) => {
      observe(next);
      const str =
        next === null ||
        next === undefined ||
        (typeof next === 'number' && Number.isNaN(next))
          ? ''
          : String(next);
      // `1e3` and `1.50` already show the number: rewriting it would change
      // the text under the person typing.
      const shown =
        typeof next === 'number' &&
        el.value !== '' &&
        Object.is(Number(el.value), next);
      if (!shown && el.value !== str) {
        this.renderer.setProperty(el, 'value', str);
      }
    };

    const syncer: ControlSyncer<unknown> = {
      writeValue,
      resync: () => writeValue(field().value()),
    };
    this.cleanupFns.push(
      field().ɵregisterControl(syncer as ControlSyncer<number | string | null>),
    );

    const ref = this.createEffect('numeric-field-model-to-dom', () => {
      field().ɵresetTrigger();
      const v = field().value();
      untracked(() => writeValue(v));
    });
    this.cleanupFns.push(() => ref.destroy());

    const onInput = () => {
      const currentModel = untracked(() => field().value());
      observe(currentModel);
      let next: number | string | null;
      if (el.value === '') {
        next = currentModel === null ? null : '';
      } else if (holdsText) {
        next = el.value;
      } else {
        next = el.valueAsNumber;
      }
      (field().set as (v: unknown) => void)(next);
    };
    const onBlur = () => field().ɵmarkTouched();
    this.cleanupFns.push(
      this.renderer.listen(el, 'input', onInput),
      this.renderer.listen(el, 'blur', onBlur),
    );
  }

  // ---------------------- Strategy: temporal ----------------------

  private bindTemporalInput(el: HTMLInputElement): void {
    const field = this.craftField as () => CraftField<unknown>;

    const writeValue = (next: unknown) => {
      let str = '';
      if (next instanceof Date) {
        str = formatDateForInput(next, this.inputType(el));
      } else if (typeof next === 'number') {
        str = formatDateForInput(new Date(next), this.inputType(el));
      } else if (typeof next === 'string') {
        str = next;
      }
      if (el.value !== str) this.renderer.setProperty(el, 'value', str);
    };

    const syncer: ControlSyncer<unknown> = {
      writeValue,
      resync: () => writeValue(field().value()),
    };
    this.cleanupFns.push(field().ɵregisterControl(syncer));

    const ref = this.createEffect('temporal-field-model-to-dom', () => {
      field().ɵresetTrigger();
      const v = field().value();
      untracked(() => writeValue(v));
    });
    this.cleanupFns.push(() => ref.destroy());

    const onInput = () => {
      const currentModel = untracked(() => field().value());
      let next: unknown;
      if (currentModel instanceof Date) {
        next = el.valueAsDate ?? null;
      } else if (typeof currentModel === 'number') {
        next = el.valueAsNumber;
      } else {
        next = el.value;
      }
      (field().set as (v: unknown) => void)(next);
    };
    const onBlur = () => field().ɵmarkTouched();
    this.cleanupFns.push(
      this.renderer.listen(el, 'input', onInput),
      this.renderer.listen(el, 'blur', onBlur),
    );
  }

  // ---------------------- Strategy: checkbox ----------------------

  private bindCheckboxInput(el: HTMLInputElement): void {
    const field = this.craftField as () => CraftField<boolean>;

    const writeValue = (next: unknown) => {
      this.renderer.setProperty(el, 'checked', !!next);
    };

    const syncer: ControlSyncer<unknown> = {
      writeValue,
      resync: () => writeValue(field().value()),
    };
    this.cleanupFns.push(
      field().ɵregisterControl(syncer as ControlSyncer<boolean>),
    );

    const ref = this.createEffect('checkbox-field-model-to-dom', () => {
      field().ɵresetTrigger();
      const v = field().value();
      untracked(() => writeValue(v));
    });
    this.cleanupFns.push(() => ref.destroy());

    const onChange = () => {
      (field().set as (v: unknown) => void)(el.checked);
    };
    const onBlur = () => field().ɵmarkTouched();
    this.cleanupFns.push(
      this.renderer.listen(el, 'change', onChange),
      this.renderer.listen(el, 'blur', onBlur),
    );
  }

  // ---------------------- Strategy: radio ----------------------

  private bindRadioInput(el: HTMLInputElement): void {
    const field = this.craftField as () => CraftField<unknown>;

    const writeValue = (next: unknown) => {
      this.renderer.setProperty(
        el,
        'checked',
        next !== null && next !== undefined && el.value === String(next),
      );
    };

    const syncer: ControlSyncer<unknown> = {
      writeValue,
      resync: () => writeValue(field().value()),
    };
    this.cleanupFns.push(field().ɵregisterControl(syncer));

    // Set the radio name from the field path so radios bound to the same field group naturally
    const path = field().ɵpath;
    if (path.length > 0 && !this.renderer.attributeOf(el, 'name')) {
      this.renderer.setAttribute(el, 'name', path.join('.'));
    }

    const ref = this.createEffect('radio-field-model-to-dom', () => {
      field().ɵresetTrigger();
      const v = field().value();
      untracked(() => writeValue(v));
    });
    this.cleanupFns.push(() => ref.destroy());

    const onChange = () => {
      if (el.checked) {
        (field().set as (v: unknown) => void)(el.value);
      }
    };
    const onBlur = () => field().ɵmarkTouched();
    this.cleanupFns.push(
      this.renderer.listen(el, 'change', onChange),
      this.renderer.listen(el, 'blur', onBlur),
    );
  }

  // ---------------------- Strategy: select ----------------------

  private bindSelectInput(el: HTMLSelectElement): void {
    const field = this.craftField as () => CraftField<string>;

    const writeValue = (next: unknown) => {
      const str = next === null || next === undefined ? '' : String(next);
      if (el.value !== str) this.renderer.setProperty(el, 'value', str);
    };

    const syncer: ControlSyncer<unknown> = {
      writeValue,
      resync: () => writeValue(field().value()),
    };
    this.cleanupFns.push(
      field().ɵregisterControl(syncer as ControlSyncer<string>),
    );

    const ref = this.createEffect('select-field-model-to-dom', () => {
      field().ɵresetTrigger();
      const v = field().value();
      untracked(() => writeValue(v));
    });
    this.cleanupFns.push(() => ref.destroy());

    const onChange = () => {
      (field().set as (v: unknown) => void)(el.value);
    };
    const onBlur = () => field().ɵmarkTouched();
    this.cleanupFns.push(
      this.renderer.listen(el, 'change', onChange),
      this.renderer.listen(el, 'blur', onBlur),
    );
  }

  /**
   * A custom control is touched as a native one is: when it loses the focus.
   * Its host is rarely the focused element, so `focusout` bubbling from inside
   * is heard, and the focus moving between its own parts is not a departure.
   */
  private bindTouchedOnFocusLeave(): void {
    const el = this.element;
    this.cleanupFns.push(
      this.renderer.listen(el, 'focusout', (event) => {
        const next = 'relatedTarget' in event ? event.relatedTarget : null;
        if (next instanceof Node && el.contains(next)) return;
        this.craftField().ɵmarkTouched();
      }),
    );
  }

  // ---------------------- Strategy: signal value control ----------------------

  private bindSignalValueControl(): void {
    const control = this
      .customValueControl as CraftValueControl<unknown> | null;
    if (!control) return;
    const field = this.craftField as () => CraftField<unknown>;
    let lastWrittenFromModel: unknown = Symbol('uninitialized');
    let lastReadFromControl: unknown = Symbol('uninitialized');

    // Model -> Control
    const modelEffect = this.createEffect(
      'custom-value-model-to-control',
      () => {
        field().ɵresetTrigger();
        const v = field().value();
        untracked(() => {
          lastWrittenFromModel = v;
          if (control.value() !== v) {
            control.value.set(v);
          }
        });
      },
    );
    this.cleanupFns.push(() => modelEffect.destroy());

    // Control -> Model
    const controlEffect = this.createEffect(
      'custom-value-control-to-model',
      () => {
        const v = control.value();
        untracked(() => {
          if (v === lastWrittenFromModel) return;
          if (v === lastReadFromControl) return;
          lastReadFromControl = v;
          (field().set as (v: unknown) => void)(v);
        });
      },
    );
    this.cleanupFns.push(() => controlEffect.destroy());
    this.bindTouchedOnFocusLeave();
  }

  // ---------------------- Strategy: signal checkbox control ----------------------

  private bindSignalCheckboxControl(): void {
    const control = this.customCheckboxControl as CraftCheckboxControl | null;
    if (!control) return;
    const field = this.craftField as () => CraftField<boolean>;
    let lastWrittenFromModel: boolean | symbol = Symbol('uninitialized');
    let lastReadFromControl: boolean | symbol = Symbol('uninitialized');

    const modelEffect = this.createEffect(
      'custom-checkbox-model-to-control',
      () => {
        field().ɵresetTrigger();
        const v = field().value();
        untracked(() => {
          lastWrittenFromModel = v;
          if (control.checked() !== v) control.checked.set(v);
        });
      },
    );
    this.cleanupFns.push(() => modelEffect.destroy());

    const controlEffect = this.createEffect(
      'custom-checkbox-control-to-model',
      () => {
        const v = control.checked();
        untracked(() => {
          if (v === lastWrittenFromModel) return;
          if (v === lastReadFromControl) return;
          lastReadFromControl = v;
          (field().set as (v: boolean) => void)(v);
        });
      },
    );
    this.cleanupFns.push(() => controlEffect.destroy());
    this.bindTouchedOnFocusLeave();
  }
}

/** Mounts the complete native/custom-control field synchronization contract. */
export function bindCraftField<T>(
  element: HTMLElement,
  // Either view of a field: the binding restores the direct reads itself.
  field: Omit<CraftField<T>, 'ɵreads'>,
  renderer: CraftDomAdapter,
  injector: CraftInjector,
  customValueControl: CraftValueControl<unknown> | null = null,
  customCheckboxControl: CraftCheckboxControl | null = null,
  createEffect?: CraftNodeEffectFactory,
): () => void {
  const binding = new CraftFieldBinding(
    element,
    renderer,
    injector,
    field,
    customValueControl,
    customCheckboxControl,
    createEffect,
  );
  binding.mount();
  return () => binding.destroy();
}

export type BoundCraftFieldDirective<Field> = CraftNodeDirective<
  Readonly<Record<never, never>>
> &
  CraftFieldValidationCasesCarrier<
    FieldValidationCasesOf<
      Field extends (...args: any[]) => Generator<any, infer Resolved, any>
        ? Resolved
        : Field
    >
  > &
  ɵCraftNodeDirectiveReadsCarrier<
    Field extends (...args: never[]) => infer Result
      ? CraftCallbackYields<Result>
      : never
  > &
  CraftFieldExceptionSourceCarrier;

const functionalFieldDirectives = new WeakMap<
  object,
  CraftNodeDirective<Readonly<Record<never, never>>>
>();

/**
 * Binds a `CraftField` to one concrete Craft DOM node.
 *
 * @example
 * input({ type: 'email' }).pipe(CraftFieldDirective(form.selectEmail()))
 *
 * Use the field returned by `selectXxx()` when it is configured through
 * `insertSelectFormTree`, because selection materializes the branch insertions.
 */
type CraftFieldValueOf<Field> = Field extends {
  readonly value: { readonly [REACTIVE_VALUE_TYPE]: infer Value };
}
  ? Value
  : Field extends { set: (next: infer Value) => void }
    ? Value
    : Field extends { readonly value: Signal<infer Value> }
      ? Value
      : never;

/**
 * A service shortcut to a field selector (`View.loginForm.form.selectEmail`):
 * the selector runs at mount, in the node's injector, so a service-driven
 * template binds a selected field without the service republishing it. That
 * service has to be provided, like one read by an attribute.
 */
export function CraftFieldDirective<
  Selector extends () => Generator<
    any,
    { readonly value: (...args: any[]) => unknown; set: (next: any) => void },
    any
  >,
>(select: Selector): BoundCraftFieldDirective<Selector>;
export function CraftFieldDirective<
  Field extends {
    readonly value: (...args: any[]) => unknown;
    set: (next: any) => void;
  },
>(field: Field): BoundCraftFieldDirective<Field>;
export function CraftFieldDirective<
  Field extends {
    readonly value: (...args: any[]) => unknown;
    set: (next: any) => void;
  },
>(field: Field): BoundCraftFieldDirective<Field> {
  // A service shortcut (`View.titleForm.form`) is not the field yet: the
  // service only exists once the node is rendered, so the field is resolved
  // from the node's injector at mount.
  const isShortcut = !isCraftField(field) && typeof field === 'function';
  if (!isCraftField(field) && !isShortcut) {
    throw new TypeError('CraftFieldDirective requires a CraftField.');
  }

  const key = field as object;
  const existing = functionalFieldDirectives.get(key);
  if (existing) return existing as BoundCraftFieldDirective<Field>;

  const directive = craftNodeDirective<Readonly<Record<never, never>>>(
    'CraftFieldDirective',
    [],
    (context) => {
      const resolvedField: unknown = isShortcut
        ? executeYieldable(
            field as unknown as () => unknown,
            [],
            context.injector as CraftInjector,
          )
        : field;
      if (!isCraftField(resolvedField)) {
        throw new TypeError('CraftFieldDirective requires a CraftField.');
      }
      const releaseBinding = bindCraftField(
        context.element as HTMLElement,
        resolvedField as unknown as CraftField<CraftFieldValueOf<Field>>,
        context.renderer,
        context.injector,
        injectCraftFieldValueControlIn(context.injector),
        injectCraftFieldCheckboxControlIn(context.injector),
        ɵinjectCraftNodeEffectFactoryIn(context.injector),
      );
      const source = (resolvedField as CraftFieldExceptionSourceCarrier)[
        CRAFT_FIELD_EXCEPTION_SOURCE
      ];
      const boundary = ɵinjectCraftFieldExceptionBoundaryIn(context.injector);
      const releaseBoundary =
        source && boundary
          ? boundary.register(source, context.element)
          : undefined;
      return () => {
        releaseBoundary?.();
        releaseBinding();
      };
    },
  );
  functionalFieldDirectives.set(key, directive);
  return directive as BoundCraftFieldDirective<Field>;
}

function formatMinMax(value: number | Date, inputType: string): string {
  if (value instanceof Date) return formatDateForInput(value, inputType);
  return String(value);
}

function formatDateForInput(date: Date, inputType: string): string {
  if (Number.isNaN(date.getTime())) return '';
  const t = inputType.toLowerCase();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mi = pad2(date.getMinutes());
  switch (t) {
    case 'date':
      return `${yyyy}-${mm}-${dd}`;
    case 'datetime-local':
      return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
    case 'time':
      return `${hh}:${mi}`;
    case 'month':
      return `${yyyy}-${mm}`;
    case 'week': {
      // ISO week formatting; simplified
      const target = new Date(date);
      target.setHours(0, 0, 0, 0);
      target.setDate(target.getDate() + 3 - ((target.getDay() + 6) % 7));
      const firstThursday = new Date(target.getFullYear(), 0, 4);
      const week =
        1 +
        Math.round(
          ((target.getTime() - firstThursday.getTime()) / 86400000 -
            3 +
            ((firstThursday.getDay() + 6) % 7)) /
            7,
        );
      return `${target.getFullYear()}-W${pad2(week)}`;
    }
    default:
      return date.toISOString();
  }
}
