import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { addFormCopy, type FormCopy } from './form-copy.js';

export type FormGeneratorOptions = {
  readonly name: string;
  readonly rootDir?: string;
  readonly advanced?: boolean;
  readonly force?: boolean;
};

export type FormGeneratorResult = {
  readonly directory: string;
  readonly changedFiles: readonly string[];
  readonly advanced: boolean;
};

function slugify(value: string): string {
  const slug = value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  if (!slug) throw new Error('A form name is required.');
  return slug;
}

function camelName(type: string): string {
  return type.charAt(0).toLowerCase() + type.slice(1);
}

function typeName(slug: string): string {
  return slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/** What a form's source needs to know about the project it lands in. */
type FormSource = {
  /** File and DOM name: `pet-shop`. */
  readonly name: string;
  readonly type: string;
  /** Names the texts the template shows, ahead of it. */
  readonly declarations: string;
  /** Writes one visible text as an expression. */
  readonly text: (key: keyof typeof FORM_COPY) => string;
  /** Path to the i18n module, `undefined` without a catalog. */
  readonly i18nImport: string | undefined;
};

const FORM_COPY = {
  nameLabel: ['Name', 'Nom'],
  nameRequired: ['Name is required.', 'Le nom est obligatoire.'],
  emailLabel: ['Email', 'E-mail'],
  emailRequired: ['Email is required.', 'L’e-mail est obligatoire.'],
  emailInvalid: ['Enter a valid email.', 'Saisissez un e-mail valide.'],
  cityLabel: ['City', 'Ville'],
  cityRequired: ['City is required.', 'La ville est obligatoire.'],
  postalCodeLabel: ['Postal code', 'Code postal'],
  postalCodeRequired: [
    'Postal code is required.',
    'Le code postal est obligatoire.',
  ],
  save: ['Save', 'Enregistrer'],
  rejected: [
    'The server rejected this value.',
    'Le serveur a refusé cette valeur.',
  ],
} as const satisfies FormCopy;

function basicFormSource({
  name,
  type,
  text,
  declarations,
  i18nImport,
}: FormSource): string {
  const formName = `${type}Form`;
  const field = camelName(type);
  const i18n = i18nImport ? `import { I18n } from '${i18nImport}';\n` : '';
  return `import {
  button,
  craftComponent,
  fieldErrorNode,
  form,
  ifNode,
  input,
  label,
  p,
} from '@craft-ts/component';
import {
  cEmail,
  cRequired,
  CraftFieldDirective,
  craftException,
  craftSleep,
  insertForm,
  insertFormAttributes,
  insertFormSubmit,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  insertStateReactOnMutation,
  mutation,
  state,
  type ValidatedFormValue,
} from '@craft-ts/core';
${i18n}
export type ${type}FormValue = {
  name: string;
  email: string;
};

export const ${formName} = craftComponent('${type}Form', function* () {
  const save${type} = yield* mutation('save${type}', {
    method: (value: NonNullable<ValidatedFormValue<${type}FormValue>>) => value,
    loader: function* ({ params }) {
      // Stands for the request this form sends.
      yield* craftSleep(200);
      return params.email.endsWith('@taken.test')
        ? craftException({ _tag: '${type.toUpperCase()}_EMAIL_ALREADY_USED' }, { field: 'email' })
        : params;
    },
  });
  const ${field} = yield* state(
    '${field}',
    { name: '', email: '' } satisfies ${type}FormValue,
    insertForm(
      insertSelectFormTree(
        'name',
        insertNoopTypingAnchor,
        insertFormAttributes(() => ({ validators: [cRequired()] })),
      ),
      insertSelectFormTree(
        'email',
        insertNoopTypingAnchor,
        insertFormAttributes(() => ({ validators: [cRequired(), cEmail()] })),
      ),
      insertFormSubmit(save${type}),
    ),
  );
  // The last value the server accepted.
  yield* state(
    'saved${type}',
    { name: '', email: '' } satisfies ${type}FormValue,
    insertStateReactOnMutation(save${type}, {
      update: ({ mutationValue }) => mutationValue,
    }),
  );

${declarations}  return form(
    '${name}-form',
    {
      *submit(event) {
        event.preventDefault();
        yield* ${field}.form.submit();
      },
    },
    [
      label({ htmlFor: '${name}-name' }, ${text('nameLabel')}),
      input('${name}-name', { id: '${name}-name' })
        .pipe(CraftFieldDirective(${field}.form.selectName()))
        .pipe(
          fieldErrorNode.exhaustive({
            required: () => p(${text('nameRequired')}),
          }),
        ),
      label({ htmlFor: '${name}-email' }, ${text('emailLabel')}),
      input('${name}-email', { id: '${name}-email', type: 'email' })
        .pipe(CraftFieldDirective(${field}.form.selectEmail()))
        .pipe(
          fieldErrorNode.exhaustive({
            required: () => p(${text('emailRequired')}),
            email: () => p(${text('emailInvalid')}),
          }),
        ),
      button(
        '${name}-submit',
        { type: 'submit', disabled: ${field}.form.submitting },
        ${text('save')},
      ),
      ifNode(save${type}.hasException, () => p(${text('rejected')})),
    ],
  );
});

export default ${formName};
`;
}

function advancedFormSource({
  name,
  type,
  text,
  declarations,
  i18nImport,
}: FormSource): string {
  const formName = `${type}Form`;
  const field = camelName(type);
  const i18n = i18nImport ? `import { I18n } from '${i18nImport}';\n` : '';
  return `import {
  button,
  craftComponent,
  fieldErrorNode,
  form,
  ifNode,
  input,
  label,
  p,
} from '@craft-ts/component';
import {
  cEmail,
  cRequired,
  CraftFieldDirective,
  craftException,
  craftSleep,
  craftPipe,
  insertForm,
  insertFormAttributes,
  insertFormSchema,
  insertFormSubmit,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  insertStateReactOnMutation,
  mutation,
  rawReactiveFacade,
  state,
  type StandardSchemaV1,
  type ValidatedFormValue,
} from '@craft-ts/core';
${i18n}
export type ${type}FormValue = {
  name: string;
  email: string;
  includeAddress: boolean;
  address: { city: string; postalCode: string };
};

function is${type}(value: unknown): value is ${type}FormValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    Boolean(value.name) &&
    'email' in value &&
    Boolean(value.email)
  );
}

const ${field}Schema: StandardSchemaV1<${type}FormValue, ${type}FormValue> = {
  '~standard': {
    version: 1,
    vendor: 'craft-ts-form-generator',
    validate(value: unknown) {
      return is${type}(value)
        ? { value }
        : { issues: [{ message: 'name and email are required' }] };
    },
  },
};

const empty${type}: ${type}FormValue = {
  name: '',
  email: '',
  includeAddress: true,
  address: { city: '', postalCode: '' },
};

export const ${formName} = craftComponent('${type}Form', function* () {
  const save${type} = yield* mutation('save${type}', {
    method: (value: NonNullable<ValidatedFormValue<${type}FormValue>>) => value,
    loader: function* ({ params }) {
      // Stands for the request this form sends.
      yield* craftSleep(200);
      return params.email.endsWith('@taken.test')
        ? craftException({ _tag: '${type.toUpperCase()}_EMAIL_ALREADY_USED' }, { field: 'email' })
        : params;
    },
  });
  const includeAddress = yield* state('includeAddress', true);
  const ${field} = yield* state(
    '${field}',
    empty${type},
    insertForm(
      insertFormSchema(${field}Schema),
      insertSelectFormTree(
        'name',
        insertNoopTypingAnchor,
        insertFormAttributes(() => ({ validators: [cRequired()] })),
      ),
      insertSelectFormTree(
        'email',
        insertNoopTypingAnchor,
        insertFormAttributes(() => ({ validators: [cRequired(), cEmail()] })),
      ),
      insertSelectFormTree('address', function* (context) {
        yield* craftPipe(
          context,
          insertNoopTypingAnchor,
          insertSelectFormTree(
            'city',
            insertNoopTypingAnchor,
            insertFormAttributes(() => ({
              validators: [cRequired()],
              hidden: () => !rawReactiveFacade(includeAddress)(),
            })),
          ),
          insertSelectFormTree(
            'postalCode',
            insertNoopTypingAnchor,
            insertFormAttributes(() => ({
              validators: [cRequired()],
              hidden: () => !rawReactiveFacade(includeAddress)(),
            })),
          ),
        );
      }),
      insertFormSubmit(save${type}),
    ),
  );
  // Add cAsyncValidate here when an async uniqueness resource is available.
  // The last value the server accepted.
  yield* state(
    'saved${type}',
    empty${type},
    insertStateReactOnMutation(save${type}, {
      update: ({ mutationValue }) => mutationValue,
    }),
  );

${declarations}  return form(
    '${name}-form',
    {
      *submit(event) {
        event.preventDefault();
        yield* ${field}.form.submit();
      },
    },
    [
      label({ htmlFor: '${name}-name' }, ${text('nameLabel')}),
      input('${name}-name', { id: '${name}-name' })
        .pipe(CraftFieldDirective(${field}.form.selectName()))
        .pipe(
          fieldErrorNode.exhaustive({
            required: () => p(${text('nameRequired')}),
          }),
        ),
      label({ htmlFor: '${name}-email' }, ${text('emailLabel')}),
      input('${name}-email', { id: '${name}-email', type: 'email' })
        .pipe(CraftFieldDirective(${field}.form.selectEmail()))
        .pipe(
          fieldErrorNode.exhaustive({
            required: () => p(${text('emailRequired')}),
            email: () => p(${text('emailInvalid')}),
          }),
        ),
      ifNode(includeAddress, () => [
        label({ htmlFor: '${name}-city' }, ${text('cityLabel')}),
        input('${name}-city', { id: '${name}-city' })
          .pipe(CraftFieldDirective(${field}.form.selectAddress().selectCity()))
          .pipe(
            fieldErrorNode.exhaustive({
              required: () => p(${text('cityRequired')}),
            }),
          ),
        label({ htmlFor: '${name}-postal-code' }, ${text('postalCodeLabel')}),
        input('${name}-postal-code', { id: '${name}-postal-code' })
          .pipe(
            CraftFieldDirective(
              ${field}.form.selectAddress().selectPostalCode(),
            ),
          )
          .pipe(
            fieldErrorNode.exhaustive({
              required: () => p(${text('postalCodeRequired')}),
            }),
          ),
      ]),
      button(
        '${name}-submit',
        { type: 'submit', disabled: ${field}.form.submitting },
        ${text('save')},
      ),
      ifNode(save${type}.hasException, () => p(${text('rejected')})),
    ],
  );
});

export default ${formName};
`;
}

function testSource(name: string, type: string, advanced: boolean): string {
  const formName = `${type}Form`;
  return `// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import ${formName} from './${name}-form';

describe('${type} form', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
  });

  it('renders the generated form and exposes validation controls', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const mounted = mountCraftComponent(${formName}, host, CraftTestBed.inject(CraftInjector));
    CraftTestBed.tick();
    expect(host.querySelector('form')).not.toBeNull();
    expect(host.querySelectorAll('input').length).toBeGreaterThanOrEqual(${advanced ? 2 : 2});
    mounted.destroy();
  });

  it('submits through the form boundary and renders validation feedback', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const mounted = mountCraftComponent(${formName}, host, CraftTestBed.inject(CraftInjector));
    CraftTestBed.tick();
    const before = host.querySelectorAll('p').length;
    host.querySelector('form')?.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    CraftTestBed.tick();
    expect(host.querySelectorAll('p').length).toBeGreaterThan(before);
    mounted.destroy();
  });
});
`;
}

export async function runFormAdd(
  options: FormGeneratorOptions,
): Promise<FormGeneratorResult> {
  const name = slugify(options.name);
  const type = typeName(name);
  const rootDir = resolve(options.rootDir ?? process.cwd());
  // A form belongs to its feature when the project already has one.
  const feature = join(rootDir, 'src', 'app', 'features', name);
  const inFeature = existsSync(feature);
  const directory = inFeature ? feature : join(rootDir, 'src', 'app', name);
  const i18n = existsSync(join(rootDir, 'src/i18n/catalog.ts'));
  const copy: FormCopy = Object.fromEntries(
    Object.entries(FORM_COPY).filter(
      ([key]) => options.advanced || !/^(city|postalCode)/.test(key),
    ),
  );
  const source: FormSource = {
    name,
    type,
    // A translation is bound here: a template binding only reads it.
    declarations: i18n
      ? `${Object.keys(copy)
          .map(
            (key) =>
              `  const ${key}Text = I18n.translate('ui.forms.${camelName(type)}.${key}');\n`,
          )
          .join('')}\n`
      : '',
    text: (key) => (i18n ? `${key}Text` : `'${FORM_COPY[key][0]}'`),
    i18nImport: i18n
      ? relative(directory, join(rootDir, 'src/i18n')).split(sep).join('/')
      : undefined,
  };
  const files: Record<string, string> = {
    [`${name}-form.ts`]: options.advanced
      ? advancedFormSource(source)
      : basicFormSource(source),
    [`${name}-form.spec.ts`]: testSource(name, type, options.advanced === true),
    // A feature has its own README.
    ...(inFeature
      ? {}
      : {
          ['README.md']: `# ${type} form\n\nGenerated with craft add form ${name}${options.advanced ? ' --advanced' : ''}.\n\nBind the selected fields with CraftFieldDirective, keep validation in insertFormAttributes, and connect writes with insertFormSubmit.\n`,
        }),
  };
  const existing = Object.keys(files).filter((file) =>
    existsSync(join(directory, file)),
  );
  if (existing.length > 0 && !options.force) {
    throw new Error(
      `Refusing to overwrite generated form files: ${existing.map((file) => join(directory, file)).join(', ')}. Use --force to replace them.`,
    );
  }

  await Promise.all(
    Object.entries(files).map(async ([file, contents]) => {
      const target = join(directory, file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, contents, 'utf8');
    }),
  );
  const translated = i18n
    ? await addFormCopy(rootDir, camelName(type), copy)
    : undefined;
  return {
    directory,
    changedFiles: [
      ...Object.keys(files).map((file) => join(directory, file)),
      ...(translated ?? []),
    ].map((file) => relative(rootDir, file)),
    advanced: options.advanced === true,
  };
}
