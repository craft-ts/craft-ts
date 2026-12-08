import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { exportResumeRecipeToPlaywright } from './resume-playwright-export.js';

describe('recipe Playwright export', () => {
  it('turns visible-text and route expectations into Playwright assertions', () => {
    const exported = exportResumeRecipeToPlaywright({
      id: 'recipe-1',
      origin: 'http://localhost:4204',
      objective: { goal: 'Refuser une commande en rupture' },
      steps: [
        { type: 'goto', route: '/paiement' },
        { type: 'act', action: { id: 'confirm-order' } },
        {
          type: 'expect',
          level: 'essential',
          condition: { text: 'Stock insuffisant' },
        },
        {
          type: 'expect',
          level: 'essential',
          condition: { route: '/paiement' },
        },
        {
          type: 'expect',
          level: 'essential',
          condition: {
            address: 'service:cart / state:cartLines',
            path: '0.quantity',
            equals: 2,
          },
        },
      ],
    });

    expect(exported.source).toContain(
      "import { expect, test } from '@playwright/test';",
    );
    // Rendered text without the agent's panels, as the tab runner reads it.
    expect(exported.source).toContain(
      'await expect.poll(() => visibleText(page)).toMatch(new RegExp("Stock insuffisant"));',
    );
    expect(exported.source).toContain('document.body.innerText');
    expect(exported.source).toContain('[data-craft-guided-resume-chat]');
    const parsed = ts.transpileModule(exported.source, {
      reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    });
    expect(parsed.diagnostics).toEqual([]);
    expect(exported.source).toContain('url.pathname.startsWith("/paiement")');
    expect(exported.manualSteps).toEqual([4]);
  });
});
