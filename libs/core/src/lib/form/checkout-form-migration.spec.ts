import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { craftException } from '../craft-exception';
import { mutation } from '../mutation';
import { query } from '../query';
import { state } from '../state';
import { insertNoopTypingAnchor } from '../insert-noop-typing-anchor';
import { craftPipe } from '../craft-pipe';
import { insertForm } from './insert-form';
import { insertFormAttributes } from './insert-form-attributes';
import { insertFormSubmit } from './insert-form-submit';
import { formTreeNeed, makeFormTreeInsert } from './make-form-tree-insert';
import {
  insertSelectFormTree,
  selectFormTree,
} from './insert-select-form-tree';
import { cAsyncValidate, cMaxLength, cRequired } from './validator';
import { craftUse } from '../craft-use';
import {
  flushCraftTest,
  setupCraftServiceTest,
} from '../setup-craft-service-test';

type CheckoutForm = {
  delivery: {
    location: { city: string; country: string } | null;
    street: string;
    useSameAsBilling: boolean;
    billingLocation: { city: string; country: string } | null;
    billingStreet: string;
  };
  schedule: {
    type: 'asap' | 'scheduled';
    date: string;
    time: string;
  };
  notes: string;
  coupon: { code: string };
};

describe('migrated checkout form', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('composes nested validators, async coupon validation and mutation submit', async () => {
    const { injector } = setupCraftServiceTest();
    await injector.run(async () => {
      const submitted = vi.fn();
      const couponQuery = craftUse(
        query('couponQuery', {
          method: (code: string) => code.trim(),
          loader: async ({ params: code }) => ({
            valid: code === 'SAVE20',
            message: code === 'SAVE20' ? undefined : 'Invalid coupon',
          }),
        }),
      );
      const submitMutation = craftUse(
        mutation('submitMutation', {
          method: (value: CheckoutForm) => value,
          loader: async ({ params }) => {
            submitted(params);
            return params;
          },
        }),
      );
      const initial = {
        delivery: {
          location: null,
          street: '',
          useSameAsBilling: true,
          billingLocation: null,
          billingStreet: '',
        },
        schedule: { type: 'asap', date: '', time: '' },
        notes: '',
        coupon: { code: '' },
      } as CheckoutForm satisfies CheckoutForm;
      let readModel: () => CheckoutForm = () => initial;
      let usesSameAsBilling = () => true;

      const { insertDeliveryTree } = makeFormTreeInsert(
        'Delivery',
        formTreeNeed<CheckoutForm['delivery']>(),
        function* (deliveryContext) {
          yield* craftPipe(
            deliveryContext,
            function* (context) {
              yield* selectFormTree(context, 'street', function* (fieldContext) {
                yield* craftPipe(
                  fieldContext,
                  insertNoopTypingAnchor,
                  insertFormAttributes(() => ({
                    validators: [cRequired(), cMaxLength({ maxLength: 250 })],
                  })),
                );
              });
            },
            function* (context) {
              yield* selectFormTree(context, 'location', function* (fieldContext) {
                yield* craftPipe(
                  fieldContext,
                  insertNoopTypingAnchor,
                  insertFormAttributes(() => ({
                    validators: [cRequired()],
                  })),
                );
              });
            },
            function* (context) {
              yield* selectFormTree(context, 'billingStreet', function* (fieldContext) {
                yield* craftPipe(
                  fieldContext,
                  insertNoopTypingAnchor,
                  insertFormAttributes(() => ({
                    validators: [
                      cRequired({
                        when: () => !usesSameAsBilling(),
                      }),
                    ],
                  })),
                );
              });
            },
          );
        },
      );
      const { insertCouponTree } = makeFormTreeInsert(
        'Coupon',
        formTreeNeed<CheckoutForm['coupon']>(),
        function* (context) {
          yield* selectFormTree(context, 'code', function* (fieldContext) {
            yield* craftPipe(
              fieldContext,
              insertNoopTypingAnchor,
              insertFormAttributes(() => ({
                validators: [
                  cAsyncValidate(couponQuery, {
                    name: 'couponValidation',
                    when: () => readModel().coupon.code.length > 0,
                    exceptionsOnSuccess: ({ validateAsyncCraftResource }) =>
                      craftUse(validateAsyncCraftResource.value())?.valid
                        ? undefined
                        : craftException(
                            { _tag: 'couponInvalid' },
                            { message: 'Invalid coupon' },
                          ),
                  }),
                ],
              })),
            );
          });
        },
      );

      const checkout = craftUse(
        state(
          'checkout',
          initial,
          insertForm(
            insertSelectFormTree('delivery', insertDeliveryTree()),
            insertSelectFormTree('coupon', insertCouponTree()),
            insertFormSubmit(submitMutation),
          ),
        ),
      );
      readModel = () => craftUse(checkout());
      usesSameAsBilling = () =>
        craftUse(checkout.form.delivery.useSameAsBilling.value());

      const deliveryForm = checkout.form.selectDelivery();
      deliveryForm?.selectStreet();
      deliveryForm?.selectLocation();
      deliveryForm?.selectBillingStreet();
      const couponForm = checkout.form.selectCoupon();
      couponForm?.selectCode();
      await flushCraftTest(injector);

      expect(craftUse(checkout.form.delivery.valid())).toBe(false);
      checkout.form.delivery.street.set('123 Main St');
      checkout.form.delivery.location.set({
        city: 'Paris',
        country: 'France',
      });
      await flushCraftTest(injector);
      expect(craftUse(checkout.form.delivery.valid())).toBe(true);

      checkout.form.delivery.useSameAsBilling.set(false);
      await flushCraftTest(injector);
      expect(craftUse(checkout.form.delivery.valid())).toBe(false);
      checkout.form.delivery.billingStreet.set('456 Oak Ave');
      await flushCraftTest(injector);
      expect(craftUse(checkout.form.delivery.valid())).toBe(true);

      checkout.form.coupon.code.set('INVALID');
      await flushCraftTest(injector);
      await vi.runAllTimersAsync();
      expect(craftUse(checkout.form.coupon.code.invalid())).toBe(true);

      checkout.form.coupon.code.set('SAVE20');
      await flushCraftTest(injector);
      await vi.runAllTimersAsync();
      expect(craftUse(checkout.form.coupon.code.valid())).toBe(true);

      checkout.form.submit();
      await vi.runAllTimersAsync();
      expect(submitted).toHaveBeenCalledOnce();
    });
  });
});
