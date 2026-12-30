// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  bootstrapCraft,
  craftComponent,
  div,
  option,
  p,
  provideCraftRootComponent,
  renderCraft,
  select,
  textarea,
  type CraftComponent,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

let names = 0;
const configFor = (template: () => unknown) =>
  uncheckedAppConfig({
    providers: [
      provideCraftRootComponent(
        craftComponent(
          `ServerMarkup${++names}`,
          template as never,
        ) as CraftComponent<any>,
      ),
    ],
  });

/** The server HTML as the HTML parser reads it, before any script. */
async function parsed(template: () => unknown) {
  const { rootHtml } = await renderCraft({ config: configFor(template) });
  return new DOMParser().parseFromString(rootHtml, 'text/html').body;
}

/** The same template rendered by the browser alone. */
async function rendered(template: () => unknown) {
  const host = document.createElement('div');
  document.body.append(host);
  bootstrapCraft({ config: configFor(template), host });
  await Promise.resolve();
  return host;
}

describe('server HTML read by the parser', () => {
  beforeEach(() => document.body.replaceChildren());

  it('shows the same textarea and select values as the client', async () => {
    const template = () =>
      div([
        textarea({ value: 'hello <there>' }),
        textarea({ value: '\nsecond line' }),
        select(
          { value: 'b' },
          ['a', 'b'].map((value) => option({ value }, value)),
        ),
        select({ value: 'two' }, [option({}, 'one'), option({}, 'two')]),
      ]);
    const values = (root: Element) =>
      [...root.querySelectorAll('textarea, select')].map(
        (field) => (field as HTMLTextAreaElement).value,
      );
    const client = values(await rendered(template));
    expect(client).toEqual(['hello <there>', '\nsecond line', 'b', 'two']);
    expect(values(await parsed(template))).toEqual(client);
  });

  it('writes a camelCase style under its CSS name', async () => {
    const template = () =>
      p(
        {
          style: {
            backgroundColor: 'red',
            marginTop: '3px',
            WebkitLineClamp: 2,
            msOverflowStyle: 'none',
            cssFloat: 'left',
            '--gapSize': '1px',
          },
        } as never,
        'x',
      );
    const style = (await parsed(template))
      .querySelector('p')!
      .getAttribute('style');
    expect(style).toBe(
      'background-color: red; margin-top: 3px; -webkit-line-clamp: 2; -ms-overflow-style: none; float: left; --gapSize: 1px',
    );
  });
});
