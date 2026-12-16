// @vitest-environment jsdom
import { craftComponent } from '../component';
import { craftSignal, provideCraftSecurityPolicy } from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { button, div, img } from '../hyperscript';
import { safeResourceUrl } from '../security';
import { renderCraftComponent } from '../testing';

const AVATAR = 'https://avatars.example.test/u/1.png';
const policy = (origins: readonly string[]) =>
  provideCraftSecurityPolicy({ dom: { allowedResourceOrigins: origins } });

describe('resource origins: the injected policy is the single source of truth', () => {
  it('renders a remote image whose origin only the policy declares', async () => {
    const component = craftComponent('policyOnlyAvatar', () =>
      img({ alt: '', src: AVATAR }),
    );
    const { nativeElement, destroy } = await renderCraftComponent(component, {
      providers: [policy(['https://avatars.example.test'])],
    });

    expect(nativeElement.querySelector('img')?.getAttribute('src')).toBe(
      AVATAR,
    );
    destroy();
  });

  it('renders it through safeResourceUrl, which declares no origin itself', async () => {
    const component = craftComponent('helperAvatar', () =>
      img({ alt: '', src: safeResourceUrl(AVATAR) }),
    );
    const { nativeElement, destroy } = await renderCraftComponent(component, {
      providers: [policy(['https://avatars.example.test'])],
    });

    expect(nativeElement.querySelector('img')?.getAttribute('src')).toBe(
      AVATAR,
    );
    destroy();
  });

  it('still blocks the origin at render time when the policy omits it', async () => {
    const component = craftComponent('blockedAvatar', () =>
      img({ alt: '', src: safeResourceUrl(AVATAR) }),
    );

    await expect(
      renderCraftComponent(component, { providers: [policy([])] }),
    ).rejects.toThrow('CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED');
  });

  it('keeps the policy when a handler rebinds the resource', async () => {
    // The handler runs in one batch, so the binding re-runs once the handler's
    // injection context is gone.
    const source = craftSignal('');
    const component = craftComponent('rebindAvatar', () =>
      div([
        img({ alt: '', src: () => safeResourceUrl(source()) }),
        button({ type: 'button', click: () => source.set(AVATAR) }, 'show'),
      ]),
    );
    const { nativeElement, destroy } = await renderCraftComponent(component, {
      providers: [policy(['https://avatars.example.test'])],
    });

    nativeElement.querySelector('button')?.click();

    expect(nativeElement.querySelector('img')?.getAttribute('src')).toBe(
      AVATAR,
    );
    destroy();
  });

  it('takes no allowedOrigins option', () => {
    // @ts-expect-error the policy is the only place origins are declared
    safeResourceUrl(AVATAR, {
      allowedOrigins: ['https://avatars.example.test'],
    });
  });
});
