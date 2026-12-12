// @vitest-environment node
import {
  CraftFieldDirective,
  craftService,
  cRequired,
  insertForm,
  insertFormAttributes,
  state,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  craftComponent,
  div,
  input,
  provideCraftRootComponent,
  renderCraft,
  withProviders,
} from '../index';

/** The attributes of the `<input>` named `name` in `html`. */
function inputAttributes(html: string, name: string): Map<string, string> {
  const tag = new RegExp(`<input[^>]* data-craft-name="${name}"[^>]*>`).exec(
    html,
  )?.[0];
  expect(tag).toBeDefined();
  return new Map(
    [...(tag ?? '').matchAll(/\s([\w-]+)(?:="([^"]*)")?/g)].map(
      ([, attribute, value]) => [attribute, value ?? ''],
    ),
  );
}

describe('CraftFieldDirective on a server render', () => {
  it('writes the bound field state into the HTML the browser hydrates', async () => {
    const { SsrFieldProfile, provideSsrFieldProfile } = craftService(
      { name: 'SsrFieldProfile', providedIn: 'toProvide' },
      function* () {
        yield* state(
          'name',
          'Ada',
          insertForm(
            insertFormAttributes(() => ({ validators: [cRequired()] })),
          ),
        );
        yield* state(
          'nickname',
          'ada',
          insertForm(insertFormAttributes(() => ({ readonly: () => true }))),
        );
        yield* state(
          'newsletter',
          true,
          insertForm(insertFormAttributes(() => ({ disable: () => true }))),
        );
      },
    );
    const Profile = craftComponent('SsrFieldProfileForm', function* () {
      const { name, nickname, newsletter } = yield* SsrFieldProfile();
      return div([
        input('Name', {}).pipe(CraftFieldDirective(name.form)),
        input('Nickname', {}).pipe(CraftFieldDirective(nickname.form)),
        input('Newsletter', { type: 'checkbox' }).pipe(
          CraftFieldDirective(newsletter.form),
        ),
      ]);
    }).pipe(withProviders(() => [provideSsrFieldProfile()]));

    const { rootHtml } = await renderCraft({
      config: { providers: [provideCraftRootComponent(Profile)] },
    });

    const name = inputAttributes(rootHtml, 'Name');
    expect(name.get('value')).toBe('Ada');
    expect(name.has('required')).toBe(true);
    expect(name.has('readonly')).toBe(false);
    expect(name.has('disabled')).toBe(false);

    const nickname = inputAttributes(rootHtml, 'Nickname');
    expect(nickname.get('value')).toBe('ada');
    expect(nickname.has('readonly')).toBe(true);
    expect(nickname.has('required')).toBe(false);

    const newsletter = inputAttributes(rootHtml, 'Newsletter');
    expect(newsletter.has('checked')).toBe(true);
    expect(newsletter.has('disabled')).toBe(true);
    expect(newsletter.has('value')).toBe(false);
    expect(newsletter.get('class')?.split(' ')).toContain('craft-disabled');
  });
});
