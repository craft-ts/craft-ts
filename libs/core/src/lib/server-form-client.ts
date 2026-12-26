/**
 * The browser side of forms that work without JavaScript: what `<form>` needs,
 * and what the server rendered after it refused an input. Nothing here holds a
 * secret, reads a request or signs anything: see `server-form.ts`.
 */
import { ɵcraftValueService } from './craft-service';

/** The endpoint `createServerForms` answers on. */
export const CRAFT_FORM_ENDPOINT = '/__server-forms';
/** Attribute `renderCraft` reads to add the signed token to a form. */
export const ɵCRAFT_FORM_ATTRIBUTE = 'data-server-form';
/** Hidden field that carries the signed token. */
export const ɵCRAFT_FORM_TOKEN_FIELD = 'craft-token';
/** Script holding the result of a refused form, for hydration. */
export const ɵCRAFT_FORM_RESULT_SCRIPT_ID = '__CRAFT_FORM__';
/** Only that script: any other element may carry the same id. */
export const ɵCRAFT_FORM_RESULT_SELECTOR = `script[id="${ɵCRAFT_FORM_RESULT_SCRIPT_ID}"][type="application/json"]`;

export type CraftFormResult = Readonly<{
  functionId: string;
  status: number;
  errors: Readonly<{
    form: readonly string[];
    fields: Readonly<Record<string, readonly string[] | undefined>>;
  }>;
  /** The submitted texts, without passwords and files. */
  values: Readonly<Record<string, string | readonly string[] | undefined>>;
  /** The exposed business error, when the function returned one. */
  error?: Readonly<{ _tag: string; code: string }>;
}>;

/** What one server render knows of the forms of its request. */
export type CraftFormRender = Readonly<{
  token(functionId: string): Promise<string>;
  result?: CraftFormResult;
}>;

type FormRenderHelper = () => Generator<unknown, CraftFormRender, unknown>;
const craftFormRenderService = ɵcraftValueService(
  { name: 'CraftFormRender', providedIn: 'manuallyProvidedAtRoot' },
  (inputs: { $provided: CraftFormRender }) => inputs.$provided,
) as {
  CraftFormRender: FormRenderHelper;
  provideCraftFormRender: (value: CraftFormRender) => unknown;
  CRAFT_FORM_RENDER_META_DATA: { inject(): CraftFormRender };
};

export const ɵprovideCraftFormRender = (value: CraftFormRender): unknown =>
  craftFormRenderService.provideCraftFormRender(value);

type FieldValue = string | readonly string[] | Blob | readonly Blob[];

/** Holds a file, or a list of files, under this key. */
type HasFile<Input> = true extends {
  [Key in keyof Input]-?: NonNullable<Input[Key]> extends Blob | readonly Blob[]
    ? true
    : false;
}[keyof Input]
  ? true
  : false;

type UnsupportedKeys<Input> = {
  [Key in keyof Input]-?: NonNullable<Input[Key]> extends FieldValue
    ? never
    : Key;
}[keyof Input];

/** `unknown` when a form can send this input, else a type that says why not. */
type FormCompatible<Input> = [Input] extends [object]
  ? [UnsupportedKeys<Input>] extends [never]
    ? unknown
    : {
        readonly 'formProps: a form only sends texts, lists of texts and files; convert this field in the schema': UnsupportedKeys<Input>;
      }
  : {
      readonly 'formProps: the input of a form function must be an object': never;
    };

type FormPropsOptions<Input> =
  HasFile<Input> extends true
    ? /** Written by hand: the browser does not know the server's `files`. */
      readonly [options: { readonly files: true; readonly endpoint?: string }]
    : readonly [
        options?: { readonly files?: never; readonly endpoint?: string },
      ];

export type CraftFormProps = {
  readonly action: string;
  readonly method: 'post';
  readonly enctype: 'application/x-www-form-urlencoded' | 'multipart/form-data';
  readonly 'data-server-form': string;
};

/**
 * The attributes of a `<form>` that posts to a server function without
 * JavaScript. During a server render, `renderCraft` adds the signed token.
 *
 * @example
 * form({ ...(yield* formProps(addAnimal)) }, [input({ name: 'name' })])
 */
export function* formProps<Input>(
  client: ((input: Input) => unknown) & FormCompatible<NoInfer<Input>>,
  ...[options]: FormPropsOptions<NoInfer<Input>>
): Generator<never, CraftFormProps, unknown> {
  const id = serverFunctionIdOf(client);
  return {
    action: `${options?.endpoint ?? CRAFT_FORM_ENDPOINT}?craft-function=${encodeURIComponent(id)}`,
    method: 'post',
    enctype: options?.files
      ? 'multipart/form-data'
      : 'application/x-www-form-urlencoded',
    'data-server-form': id,
  };
}

type TextValues<Input> = {
  readonly [Key in keyof Input as NonNullable<Input[Key]> extends
    | string
    | readonly string[]
    ? Key
    : never]?: Input[Key];
};

export type CraftFormResultOf<Input> = Omit<
  CraftFormResult,
  'errors' | 'values'
> &
  Readonly<{
    errors: Readonly<{
      form: readonly string[];
      fields: { readonly [Key in keyof Input]?: readonly string[] };
    }>;
    values: TextValues<Input>;
  }>;

/**
 * The refused submission of this function's form, when the page is the answer to
 * a post made without JavaScript; `undefined` otherwise.
 */
export function* formResult<Input>(
  client: (input: Input) => unknown,
): Generator<never, CraftFormResultOf<Input> | undefined, unknown> {
  const id = serverFunctionIdOf(client);
  const result = injectFormRender()?.result ?? readResultScript();
  return result?.functionId === id
    ? (result as CraftFormResultOf<Input>)
    : undefined;
}

/** Set by `createServerFunctionClient`. */
export const ɵSERVER_FUNCTION_ID = Symbol.for(
  '@craft-ts/core/server-function-id',
);

function serverFunctionIdOf(client: unknown): string {
  const id = (client as { readonly [ɵSERVER_FUNCTION_ID]?: string })[
    ɵSERVER_FUNCTION_ID
  ];
  if (id === undefined) {
    throw new TypeError(
      'CRAFT_FORM_CLIENT: give a function made by createServerFunctionClient, without client middleware: a form posted without JavaScript runs none.',
    );
  }
  return id;
}

function injectFormRender(): CraftFormRender | undefined {
  try {
    return craftFormRenderService.CRAFT_FORM_RENDER_META_DATA.inject();
  } catch {
    return undefined;
  }
}

function readResultScript(): CraftFormResult | undefined {
  const script = globalThis.document?.querySelector?.(
    ɵCRAFT_FORM_RESULT_SELECTOR,
  );
  if (!script?.textContent) return undefined;
  try {
    return JSON.parse(script.textContent) as CraftFormResult;
  } catch {
    // Not what the server wrote: the page has no refused form.
    return undefined;
  }
}
