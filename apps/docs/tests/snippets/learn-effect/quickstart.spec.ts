// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { installCraftEffectBridge, provideLayer } from '@craft-ts/effect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// #region domain
import { Context, Data, Effect, Layer } from 'effect';

export type User = { readonly id: string; readonly name: string };

export class UserNotFound extends Data.TaggedError('UserNotFound')<{
  readonly userId: string;
}> {}

export type UserRepository = {
  readonly find: (userId: string) => Effect.Effect<User, UserNotFound>;
};

export class UserRepositoryService extends Context.Service<
  UserRepositoryService,
  UserRepository
>()('quickstart/UserRepository') {}

export const UserRepositoryLive = Layer.succeed(UserRepositoryService, {
  find: (userId) =>
    userId === 'user-ada'
      ? Effect.succeed({ id: userId, name: 'Ada Lovelace' })
      : Effect.fail(new UserNotFound({ userId })),
});

export const loadUser = Effect.fnUntraced(function* (userId: string) {
  const repository = yield* UserRepositoryService;
  return yield* repository.find(userId);
});
// #endregion domain

// #region component
import { craftComponent, p, withComponentProviders } from '@craft-ts/component';
import { craftService } from '@craft-ts/core';
import { queryEffect } from '@craft-ts/effect';

export const { ProfileData, provideProfileData } = craftService(
  { name: 'ProfileData', providedIn: 'toProvide' },
  function* () {
    yield* queryEffect('profile', {
      params: () => 'user-ada',
      loader: ({ params }) => loadUser(params),
    });
  },
);

export const Profile = craftComponent(
  'EffectQuickstartProfile',
  {},
  function* () {
    return [
      p(function* () {
        return (
          (yield* (yield* ProfileData()).profile.value())?.name ?? 'Loading…'
        );
      }),
    ];
  },
).pipe(withComponentProviders(() => [provideProfileData()]));
// #endregion component

// #region bootstrap
import { provideCraftRootComponent, bootstrapCraft } from '@craft-ts/component';
import { craftAppConfig, provideAppStart } from '@craft-ts/core';

export const appConfig = craftAppConfig({
  providers: [
    provideCraftRootComponent(Profile),
    provideLayer(UserRepositoryLive),
    provideAppStart(() => {
      installCraftEffectBridge();
    }),
  ],
});

export const start = () => bootstrapCraft({ config: appConfig });
// #endregion bootstrap

describe('Effect quickstart snippet', () => {
  let disposeBridge: () => void;

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
    disposeBridge = installCraftEffectBridge();
  });

  afterEach(() => {
    disposeBridge();
    CraftTestBed.resetTestingModule();
  });

  it('renders the Effect result through a Craft query', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    const injector = CraftTestBed.rootInjector.createChild([
      provideLayer(UserRepositoryLive),
    ]);
    const mounted = mountCraftComponent(
      Profile,
      element,
      injector as unknown as CraftInjector,
    );
    CraftTestBed.tick();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(element.textContent).toContain('Ada Lovelace');

    mounted.destroy();
    injector.destroy();
  });
});
