/**
 * Formulaires : validation, soumission invalide / en double / interrompue,
 * erreurs serveur, réinitialisation.
 * Sources : TanStack/form packages/form-core/tests/FormApi.spec.ts (submission,
 * validation on submit), effect-ui examples forms, react-hook-form isSubmitting guards.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  cMinLength,
  cRequired,
  craftException,
  craftUse,
  insertForm,
  insertFormAttributes,
  insertFormSubmit,
  mutation,
  state,
  type ValidatedFormValue,
} from '@craft-ts/core';
import { deferred, inCraft, settle } from '../support/async';

type Signup = { name: string; email: string };

function signupForm(loader: (value: Signup) => Promise<unknown>, withValidation = false) {
  const submit = craftUse(
    mutation('signup', {
      method: (value: ValidatedFormValue<Signup>) => value,
      loader: ({ params }) => loader(params as Signup),
    }),
  );
  return craftUse(
    state(
      'signupForm',
      { name: 'Ada', email: 'ada@example.com' } satisfies Signup,
      (withValidation
        ? insertForm(
            insertFormAttributes(() => ({ validators: [cRequired()] })),
            insertFormSubmit(submit),
          )
        : insertForm(insertFormSubmit(submit))) as never,
    ),
  ) as any;
}

describe('[FORM] formulaires', () => {
  it('[FORM-01] soumission invalide : le loader n’est pas appelé, `hasAttemptedSubmit` passe à vrai — TanStack/form FormApi.spec « onSubmit validation blocks submission »', () =>
    inCraft(async () => {
      const loader = vi.fn(async () => 'ok');
      const form = craftUse(
        state(
          'invalid',
          '' as string,
          insertForm(
            insertFormAttributes(() => ({ validators: [cRequired()] })),
            insertFormSubmit(
              craftUse(
                mutation('submitInvalid', {
                  method: (v: ValidatedFormValue<string>) => v,
                  loader,
                }),
              ),
            ),
          ),
        ),
      );
      form.form.submit();
      await settle();
      expect(loader).not.toHaveBeenCalled();
      expect(craftUse(form.form.hasAttemptedSubmit())).toBe(true);
      expect(craftUse(form.form.submitting())).toBe(false);
    }));

  it('[FORM-02] validateur de longueur minimale : invalide puis valide après correction — TanStack/form « field validators »', () =>
    inCraft(async () => {
      const loader = vi.fn(async () => 'ok');
      const form = craftUse(
        state(
          'minlen',
          'ab' as string,
          insertForm(
            insertFormAttributes(() => ({ validators: [cMinLength({ minLength: 3 })] })),
            insertFormSubmit(
              craftUse(
                mutation('submitMinlen', {
                  method: (v: ValidatedFormValue<string>) => v,
                  loader,
                }),
              ),
            ),
          ),
        ),
      );
      form.form.submit();
      await settle();
      expect(loader).not.toHaveBeenCalled();
      form.form.set('abcd');
      form.form.submit();
      await settle();
      expect(loader).toHaveBeenCalledTimes(1);
    }));

  // `insertFormSubmit` ignore par défaut un submit() en cours d’envoi (`concurrency: 'exhaust'`). FRICTION: F-16 (corrigé)
  it('[FORM-03] double soumission pendant l’envoi : un seul appel du loader — react-hook-form « isSubmitting guards double submit » / TanStack/form « canSubmit »', () =>
    inCraft(async () => {
      const gate = deferred<string>();
      const loader = vi.fn(() => gate.promise);
      const form = signupForm(loader);
      form.form.submit();
      await settle();
      expect(craftUse(form.form.submitting())).toBe(true);
      form.form.submit();
      await settle();
      gate.resolve('ok');
      await settle();
      expect(loader).toHaveBeenCalledTimes(1);
    }));

  it('[FORM-04] exception serveur typée exposée sur le formulaire, sans lancer — effect-ui forms « server errors map to the form »', () =>
    inCraft(async () => {
      const form = signupForm(async () =>
        craftException({ _tag: 'EMAIL_TAKEN' }, { message: 'taken' as const }),
      );
      form.form.submit();
      await settle();
      expect(craftUse(form.form.hasSubmitExceptions())).toBe(true);
      expect(craftUse(form.form.submitExceptions())[0]?._tag).toBe('EMAIL_TAKEN');
    }));

  it('[FORM-05] une nouvelle soumission réussie efface l’exception précédente — TanStack/form « errors cleared on resubmit »', () =>
    inCraft(async () => {
      let fail = true;
      const form = signupForm(async () =>
        fail ? craftException({ _tag: 'EMAIL_TAKEN' }, { message: 'taken' as const }) : 'ok',
      );
      form.form.submit();
      await settle();
      expect(craftUse(form.form.hasSubmitExceptions())).toBe(true);
      fail = false;
      form.form.submit();
      await settle();
      expect(craftUse(form.form.hasSubmitExceptions())).toBe(false);
    }));

  it('[FORM-06] soumission interrompue par reset() : l’état revient à neuf et la réponse tardive est ignorée — TanStack/form « reset during submit »', () =>
    inCraft(async () => {
      const gate = deferred<string>();
      const form = signupForm(() => gate.promise);
      form.form.submit();
      await settle();
      form.form.reset();
      gate.resolve('late');
      await settle();
      expect(craftUse(form.form.submitting())).toBe(false);
      expect(craftUse(form.form.hasAttemptedSubmit())).toBe(false);
      expect(craftUse(form.form.hasSubmitExceptions())).toBe(false);
    }));

  it('[FORM-07] succès : le formulaire peut être réinitialisé et resoumis — TanStack/form « submit after reset »', () =>
    inCraft(async () => {
      const loader = vi.fn(async () => 'ok');
      const form = signupForm(loader);
      form.form.submit();
      await settle();
      form.form.reset();
      form.form.submit();
      await settle();
      expect(loader).toHaveBeenCalledTimes(2);
    }));

  it('[FORM-08] la valeur envoyée est celle validée au moment du submit, pas une modification ultérieure — react-hook-form « handleSubmit snapshot »', () =>
    inCraft(async () => {
      const gate = deferred<string>();
      const seen: Signup[] = [];
      const form = signupForm((value) => {
        seen.push(value);
        return gate.promise;
      });
      form.form.submit();
      await settle();
      form.form.patch(() => ({ name: 'Changed after submit' }));
      gate.resolve('ok');
      await settle();
      expect(seen[0].name).toBe('Ada');
    }));
});
