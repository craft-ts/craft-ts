import { craftUse } from './craft-use';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { insertStateReactOnMutation } from './insert-state-react-on-mutation';
import { mutation } from './mutation';
import { query } from './query';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';

type Item = { id: number; tag: string };
type Phase = 'idle' | 'saving' | 'done';

// Types are proved by compiling this file (`tsc -b`); the bodies only need to
// type-check, so every reaction is declared but never has to fire.
const declare = (body: () => void) => {
  const { injector } = setupCraftServiceTest();
  injector.run(body);
};

const save = () =>
  craftUse(
    mutation('save', {
      method: (id: number) => id,
      loader: async ({ params }): Promise<Item> => ({ id: params, tag: 'a' }),
    }),
  );

describe('insertReactOnMutation callback types', () => {
  it('gives success callbacks a non-optional mutationValue and none to the others', () => {
    declare(() => {
      craftUse(
        query(
          'items',
          { params: () => true, loader: async (): Promise<Item> => save0 },
          insertReactOnMutation(save(), {
            optimisticUpdate: (context) => {
              expectTypeOf(context).not.toHaveProperty('mutationValue');
              expectTypeOf(context).not.toHaveProperty('mutationError');
              return save0;
            },
            update: ({ mutationValue }) => {
              expectTypeOf(mutationValue).toEqualTypeOf<Item>();
              return mutationValue;
            },
            patch: {
              tag: ({ mutationValue }) => {
                expectTypeOf(mutationValue).toEqualTypeOf<Item>();
                return mutationValue.tag;
              },
            },
            reload: {
              onMutationLoading: (context) => {
                expectTypeOf(context).not.toHaveProperty('mutationValue');
                return false;
              },
              onMutationResolved: ({ mutationValue }) => {
                expectTypeOf(mutationValue).toEqualTypeOf<Item>();
                return false;
              },
              // An exception carries the failure only, never a success value.
              onMutationException: (context) => {
                expectTypeOf(context).not.toHaveProperty('mutationValue');
                expectTypeOf(context.mutationError).toBeUnknown();
                return false;
              },
            },
          }),
        ),
      );
    });
  });

  it('keeps the live readers honestly optional', () => {
    declare(() => {
      craftUse(
        query(
          'items',
          { params: () => true, loader: async (): Promise<Item> => save0 },
          insertReactOnMutation(save(), {
            update: ({ mutationResource, queryResource, mutationValue }) => {
              // A reader can change after the attempt published its result.
              expectTypeOf(mutationResource.value()).toEqualTypeOf<
                Item | undefined
              >();
              expectTypeOf(queryResource.value()).toEqualTypeOf<
                Item | undefined
              >();
              return mutationValue;
            },
            patch: {
              // The patched path may not exist yet in the query state.
              tag: ({ targetedState, mutationValue }) => {
                expectTypeOf(targetedState).toEqualTypeOf<string | undefined>();
                return mutationValue.tag;
              },
            },
          }),
        ),
      );
    });
  });
});

describe('insertStateReactOnMutation callback types', () => {
  it('does not let a returned literal narrow the state it targets', () => {
    declare(() => {
      const phase = craftUse(
        state(
          'phase',
          'idle' as Phase,
          insertStateReactOnMutation(save(), { update: () => 'done' }),
        ),
      );
      expectTypeOf(craftUse(phase())).toEqualTypeOf<Phase>();

      const object = craftUse(
        state(
          'object',
          { status: 'idle', n: 0 } as { status: Phase; n: number },
          insertStateReactOnMutation(save(), {
            filter: ({ stateValue }) => stateValue.status === 'idle',
            update: ({ mutationValue }) => ({
              status: 'done',
              n: mutationValue.id,
            }),
          }),
        ),
      );
      expectTypeOf(craftUse(object())).toEqualTypeOf<{
        status: Phase;
        n: number;
      }>();
    });
  });

  it('still rejects a result outside the state type', () => {
    declare(() => {
      craftUse(
        state(
          'phase',
          'idle' as Phase,
          insertStateReactOnMutation(save(), {
            // @ts-expect-error 'broken' is not a Phase
            update: () => 'broken',
          }),
        ),
      );
    });
  });
});

const save0: Item = { id: 0, tag: '' };
