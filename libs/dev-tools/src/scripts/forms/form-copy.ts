import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  IndentationText,
  Node,
  Project,
  QuoteKind,
  SyntaxKind,
  type CallExpression,
  type ObjectLiteralExpression,
} from 'ts-morph';

/** A generated form's visible text, per key: English, then French. */
export type FormCopy = Readonly<Record<string, readonly [string, string]>>;

function objectAt(
  owner: ObjectLiteralExpression,
  name: string,
): ObjectLiteralExpression {
  const existing = owner.getProperty(name);
  if (!existing) owner.addPropertyAssignment({ name, initializer: '{}' });
  const property = owner.getPropertyOrThrow(name);
  return property
    .asKindOrThrow(SyntaxKind.PropertyAssignment)
    .getInitializerIfKindOrThrow(SyntaxKind.ObjectLiteralExpression);
}

function catalogOf(call: CallExpression): ObjectLiteralExpression | undefined {
  const callee = call.getExpression().getText();
  const index =
    callee === 'defineCatalog' ? 0 : callee === 'defineLocaleLike' ? 2 : -1;
  const argument = call.getArguments()[index];
  return Node.isObjectLiteralExpression(argument) ? argument : undefined;
}

/**
 * Adds `ui.forms.<form>` to the catalog and its translations, when the project
 * has one. Returns the files it changed, `undefined` without a catalog.
 */
export async function addFormCopy(
  rootDir: string,
  form: string,
  copy: FormCopy,
): Promise<string[] | undefined> {
  const catalog = join(rootDir, 'src/i18n/catalog.ts');
  if (!existsSync(catalog)) return undefined;
  const locales = join(rootDir, 'src/i18n/locales');
  const project = new Project({
    manipulationSettings: {
      indentationText: IndentationText.TwoSpaces,
      quoteKind: QuoteKind.Single,
    },
  });
  const changed: string[] = [];
  const paths = [
    catalog,
    ...(existsSync(locales)
      ? readdirSync(locales)
          .filter((file) => file.endsWith('.ts'))
          .map((file) => join(locales, file))
      : []),
  ];
  for (const path of paths) {
    const source = project.addSourceFileAtPath(path);
    const french = /[\\/]fr[^\\/]*\.ts$/.test(path);
    for (const call of source.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const root = catalogOf(call);
      if (!root) continue;
      const forms = objectAt(objectAt(root, 'ui'), 'forms');
      if (forms.getProperty(form)) continue;
      forms.addPropertyAssignment({
        name: form,
        initializer: `{\n${Object.entries(copy)
          .map(
            ([key, [english, translated]]) =>
              `  ${key}: msg\`${french ? translated : english}\`,`,
          )
          .join('\n')}\n}`,
      });
      changed.push(path);
    }
    if (changed.includes(path)) await source.save();
  }
  if (
    !changed.includes(catalog) &&
    !project.getSourceFileOrThrow(catalog).getText().includes('defineCatalog')
  ) {
    throw new Error(
      `No defineCatalog(...) in ${catalog}: add the form's text there by hand.`,
    );
  }
  return changed;
}
