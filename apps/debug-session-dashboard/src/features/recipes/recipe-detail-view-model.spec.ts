import { describe, expect, it } from 'vitest';
import {
  recipeRunText,
  recipeStepText,
  recipeStepView,
  shortAddress,
} from './recipe-detail-view-model';
import type { ResumeRecipeRunSummary } from '../../shared/data-access/session-archive.service';

const CART = 'service:cart / state:cartLines / state:cartLines';

describe('recipe steps in business words', () => {
  it('names a primitive by the last two segments of its ordinal-free address', () => {
    expect(shortAddress(CART)).toBe('cart / cartLines');
    expect(
      shortAddress('component:CheckoutPage#3 / state:form / query:totals'),
    ).toBe('form / totals');
    expect(shortAddress('service:session')).toBe('session');
  });

  it('tells where to go and which network the recipe uses', () => {
    expect(recipeStepText({ type: 'goto', route: '/paiement' })).toBe(
      'Aller sur /paiement',
    );
    expect(recipeStepText({ type: 'network', mode: 'mocked' })).toBe(
      'Réseau simulé : aucune écriture sur le serveur',
    );
    expect(recipeStepText({ type: 'network', mode: 'functional' })).toBe(
      'Réseau réel',
    );
  });

  it('names the invoked method, its state and a summary of its arguments', () => {
    expect(
      recipeStepText({
        type: 'invoke',
        address: 'service:cart / state:cartLines / method:clear',
      }),
    ).toBe('Appeler clear (cartLines)');
    expect(
      recipeStepText({
        type: 'invoke',
        address: 'service:cart / state:cartLines / method:add',
        args: [{ productId: 'croissant', quantity: 2 }],
      }),
    ).toBe('Appeler add (cartLines) : croissant × 2');
    expect(
      recipeStepText({
        type: 'invoke',
        address: 'service:cart / state:cartLines / method:add',
        args: [
          {
            productId: 'pause-cafe',
            quantity: 1,
            selections: [{ groupId: 'pause-drink', productIds: ['iced-tea'] }],
          },
        ],
      }),
    ).toBe('Appeler add (cartLines) : pause-cafe × 1');
    expect(
      recipeStepText({
        type: 'invoke',
        address: 'service:search / method:query',
        args: ['flat white', 3],
      }),
    ).toBe('Appeler query (search) : « flat white », 3');
  });

  it('creates and ensures data in the same words', () => {
    expect(
      recipeStepText({
        type: 'create',
        address: 'service:catalog / method:createProduct',
        args: [{ name: 'Flat white', price: 4.5 }],
      }),
    ).toBe('Créer avec createProduct (catalog) : Flat white');
    expect(
      recipeStepText({
        type: 'create',
        address: 'service:catalog / method:createProduct',
        args: [{ price: 4.5, tags: ['chaud'] }],
      }),
    ).toBe(
      'Créer avec createProduct (catalog) : {"price":4.5,"tags":["chaud"]}',
    );
    expect(
      recipeStepText({
        type: 'ensure',
        condition: { address: CART, path: '0.quantity', equals: 2 },
      }),
    ).toBe('S’assurer que 0.quantity de cart / cartLines vaut 2');
  });

  it('describes clicks and typing on named controls', () => {
    expect(
      recipeStepText({ type: 'act', action: { id: 'confirm-order' } }),
    ).toBe('Cliquer sur « confirm-order »');
    expect(
      recipeStepText({ type: 'act', action: { id: 'email', fill: 'a@b.c' } }),
    ).toBe('Remplir « email » avec « a@b.c »');
    expect(
      recipeStepText({ type: 'act', action: { id: 'search', press: 'Enter' } }),
    ).toBe('Appuyer sur Enter dans « search »');
  });

  it('states expectations on state, page text and route', () => {
    expect(
      recipeStepText({
        type: 'expect',
        level: 'essential',
        condition: { address: CART, path: '0.quantity', equals: 2 },
      }),
    ).toBe(
      'Vérifier que 0.quantity de cart / cartLines vaut 2 (indispensable)',
    );
    expect(
      recipeStepText({
        type: 'expect',
        level: 'essential',
        condition: { address: CART, path: '1.productId', equals: 'pause-cafe' },
      }),
    ).toBe(
      'Vérifier que 1.productId de cart / cartLines vaut « pause-cafe » (indispensable)',
    );
    expect(
      recipeStepText({
        type: 'expect',
        level: 'essential',
        condition: { text: 'Stock insuffisant' },
      }),
    ).toBe(
      'Vérifier que la page affiche « Stock insuffisant » (indispensable)',
    );
    expect(
      recipeStepText({ type: 'expect', condition: { route: '/paiement' } }),
    ).toBe('Vérifier que la route est /paiement');
    expect(
      recipeStepText({
        type: 'expect',
        condition: { address: 'service:session / query:user', exists: true },
      }),
    ).toBe('Vérifier que session / user existe');
  });

  it('pauses for the person, until a condition when given', () => {
    expect(
      recipeStepText({ type: 'handoff', message: 'Regarde la page.' }),
    ).toBe('Pause : Regarde la page.');
    expect(
      recipeStepText({
        type: 'handoff',
        until: {
          address: 'service:session / query:currentUser',
          exists: true,
        },
      }),
    ).toBe('Attendre la personne jusqu’à ce que session / currentUser existe');
    expect(recipeStepText({ type: 'checkpoint' })).toBe(
      'Figer un point de reprise à cet état',
    );
  });

  it('keeps the raw step at hand', () => {
    const step = { type: 'act', action: { id: 'confirm-order' } };
    expect(recipeStepView(step)).toEqual({
      text: 'Cliquer sur « confirm-order »',
      raw: JSON.stringify(step, null, 2),
    });
    expect(recipeStepText({ type: 'teleport', to: 'mars' })).toBe(
      'teleport {"to":"mars"}',
    );
  });
});

describe('recipe runs in business words', () => {
  const run = {
    id: 'run-1',
    startedAt: '2026-03-04T10:00:00.000Z',
    updatedAt: '2026-03-04T10:01:00.000Z',
  };

  it.each([
    ['running', 'en cours'],
    ['waiting-human', 'attend une action'],
    ['waiting-ai', 'attend l’IA'],
    ['completed', 'réussie'],
    ['failed', 'en échec'],
    ['cancelled', 'annulée'],
    ['paused-elsewhere', 'paused-elsewhere'],
  ])('shows the status %s as « %s »', (status, text) => {
    expect(
      recipeRunText({ ...run, status } as ResumeRecipeRunSummary).split(' · '),
    ).toContain(text);
  });
});
