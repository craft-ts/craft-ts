/**
 * Harnais commun : monte un composant CraftTS dans jsdom, avec des signaux
 * exposés par un service local (le seul moyen idiomatique de donner de l'état
 * à un template).
 */
import { craftComponent, renderCraftComponent } from '@craft-ts/component';
import {
  craftExpose,
  craftService,
  withProviders,
  type craftSignal,
} from '@craft-ts/core';

type Writable = ReturnType<typeof craftSignal<any>>;
let counter = 0;

/**
 * Monte `template(members)`. `signals` est exposé par un service dédié ;
 * `members` donne les lecteurs « yieldables » correspondants.
 */
export async function mountView<S extends Record<string, Writable>>(
  signals: S,
  template: (members: { [K in keyof S]: any }) => any,
) {
  const name = `edgeCase${++counter}`;
  const { service, provider } = (() => {
    const made = craftService(
      { name, providedIn: 'toProvide' },
      function* () {
        for (const [key, value] of Object.entries(signals)) {
          yield* craftExpose(key, value);
        }
      },
    ) as Record<string, any>;
    const Pascal = name[0].toUpperCase() + name.slice(1);
    return { service: made[Pascal], provider: made[`provide${Pascal}`] };
  })();
  const component = craftComponent(`EdgeCaseView${counter}`, function* () {
    return template(yield* service());
  } as never).pipe(withProviders(() => [provider()]));
  const fixture = await renderCraftComponent(component as never);
  return fixture as typeof fixture & { element: HTMLElement };
}

export const rows = (root: ParentNode, selector = '[data-id]') =>
  Array.from(root.querySelectorAll<HTMLElement>(selector));

/** Journal des mutations DOM sans attendre la microtask du MutationObserver. */
export function recordMutations(target: Node) {
  const observer = new MutationObserver(() => undefined);
  observer.observe(target, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
  });
  return {
    take: () => observer.takeRecords(),
    stop: () => observer.disconnect(),
  };
}

let plain = 0;
/** Monte un template qui lit directement des signaux de la portée du test. */
export async function mount(template: () => any) {
  const component = craftComponent(`EdgeCasePlain${++plain}`, template as never);
  const fixture = await renderCraftComponent(component as never);
  return fixture as typeof fixture & { element: HTMLElement };
}

/** Écrit dans un champ comme le ferait un utilisateur (valeur + événement). */
export function type(field: HTMLInputElement | HTMLTextAreaElement, value: string, init: InputEventInit = {}) {
  field.value = value;
  field.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, ...init }));
}
