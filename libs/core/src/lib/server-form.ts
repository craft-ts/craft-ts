/**
 * Forms that work without JavaScript, server side: the signed token, the POST
 * that runs a server function, the 303 back and the refused input rendered again.
 * The limits, the upload slots and the bounded reading are those of
 * `createServer`.
 */
import { ɵlogRequestFailure } from './http-server';
import {
  ServerFunctionInputError,
  ServerFunctionPermissionError,
  ɵserverForms,
  type Server,
} from './server';
import {
  requiresClientContext,
  type ExposedServerFunctionDefinition,
  type ServerFunctionInput,
} from './server-function';
import type { ServerFunctionContractFileInputs } from './server-function-contract';
import { ServerFunctionFileError } from './server-function-files';
import {
  CRAFT_FORM_ENDPOINT,
  ɵCRAFT_FORM_TOKEN_FIELD as TOKEN_FIELD,
  type CraftFormRender,
  type CraftFormResult,
} from './server-form-client';

export type ServerFormFieldKind = 'text' | 'password' | 'list';

type Fields<Input, FileKeys> = {
  readonly [Key in keyof Input as Key extends FileKeys
    ? never
    : Key]-?: NonNullable<Input[Key]> extends string
    ? 'text' | 'password'
    : NonNullable<Input[Key]> extends readonly string[]
      ? 'list'
      : {
          readonly 'serverForm: a form only sends texts and lists of texts; convert this field in the schema': Key;
        };
};

type AnyFormDefinition = ExposedServerFunctionDefinition<any, any, any>;

export type ServerForm = Readonly<{
  definition: AnyFormDefinition;
  fields: Readonly<Record<string, ServerFormFieldKind>>;
}>;

/**
 * Declares that a server function is also reachable by a form, and what each
 * field of its input is. A field not listed here is refused; a `password` is
 * never written back into a page. Files come from the function's `files`.
 */
export function serverForm<Definition extends AnyFormDefinition>(
  definition: Definition,
  fields: NoInfer<
    Fields<
      ServerFunctionInput<Definition>,
      keyof ServerFunctionContractFileInputs<Definition['contract']>
    >
  >,
): ServerForm {
  return Object.freeze({
    definition,
    fields: fields as ServerForm['fields'],
  });
}

export type ServerFormsOptions = Readonly<{
  /** The registry that serves the functions of `forms`. */
  server: Server;
  forms: readonly ServerForm[];
  /** At least 32 bytes, from the application's configuration. */
  secret: string | undefined;
  /** Accepted to verify tokens signed before a rotation, never to sign. */
  previousSecrets?: readonly string[];
  /**
   * The signed-in session of a request: its tokens are bound to it. `'none'`
   * says that no token is bound to a session.
   */
  sessionId:
    | ((request: Request) => string | undefined | Promise<string | undefined>)
    | 'none';
  /** Added to the registry's `security.allowedOrigins`. */
  allowedOrigins?: readonly string[];
  /** Default: one hour. */
  tokenTtlMs?: number;
}>;

export type ServerFormPage = Readonly<{
  /** Give it to `renderCraft({ form })`. */
  form: CraftFormRender;
  /**
   * The headers of the page, read after it was rendered: a page that holds a
   * token or submitted texts is kept out of every cache, and a new visitor gets
   * the cookie its token is bound to. No token is signed once they were read.
   */
  headers(init?: HeadersInit): Headers;
}>;

export type ServerFormOutcome =
  /** The function ran: send the 303. */
  | Readonly<{ type: 'redirect'; response: Response }>
  /** Render `path` again with `page.form`, and answer with `status`. */
  | Readonly<{
      type: 'invalid';
      status: number;
      path: string;
      page: ServerFormPage;
    }>
  /** Nothing ran, or the function failed: send the response. */
  | Readonly<{ type: 'refused'; response: Response }>;

export type ServerForms = Readonly<{
  /** Where to mount `handle`, with `POST`. */
  path: string;
  /** For the `maxBodyBytes` of the route that mounts `handle`. */
  bodyLimit(request: Request): number;
  /**
   * For the `refuseBeforeBody` of that route: what the URL and the headers
   * already refuse. `handle` checks it again.
   */
  refuseBeforeBody(request: Request): Response | undefined;
  /**
   * The forms of one page. A refused input renders this request's path again;
   * `returnPath`, where a success goes, defaults to it.
   */
  page(
    request: Request,
    options?: Readonly<{ returnPath?: string }>,
  ): Promise<ServerFormPage>;
  handle(request: Request): Promise<ServerFormOutcome>;
  /**
   * A `Set-Cookie` value that retires the tokens of this browser. Send it with
   * the response that signs someone in or out.
   */
  rotate(): string;
}>;

const COOKIE = '__Host-craft-form';
const COOKIE_VALUE = /^[\w-]{43}$/;
const MIN_SECRET_BYTES = 32;
const VERSION = 'v2';
const CACHE = 'private, no-store';
/** Room for the headers and delimiter of one multipart part. */
const PART_ALLOWANCE = 4_096;
/** Repeated values of lists, and files too many, that are named as such. */
const SPARE_PARTS = 64;

export function createServerForms(options: ServerFormsOptions): ServerForms {
  const access = ɵserverForms.accessOf(options.server);
  if (!access) {
    throw new Error(
      'CRAFT_FORM_SERVER: createServerForms takes the object createServer returned.',
    );
  }
  const secrets = [
    requiredSecret(options.secret),
    ...(options.previousSecrets ?? []).map(requiredSecret),
  ];
  const ttlMs = options.tokenTtlMs ?? 3_600_000;
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1) {
    throw new RangeError('tokenTtlMs must be a positive integer.');
  }
  const forms = new Map<string, ServerForm>();
  for (const form of options.forms) {
    const id = form.definition.contract.id as string;
    const refuse = (reason: string): never => {
      throw new Error(`CRAFT_FORM_DECLARATION: "${id}" ${reason}`);
    };
    if (forms.has(id)) refuse('is declared twice.');
    if (access.definition(id) !== form.definition) {
      refuse('is not a function this registry serves over HTTP.');
    }
    if (requiresClientContext(form.definition)) {
      refuse(
        'needs a client context, which a form posted without JavaScript cannot send.',
      );
    }
    const files = Object.keys(
      ɵserverForms.declaredFiles(form.definition) ?? {},
    );
    for (const name of [...Object.keys(form.fields), ...files]) {
      if (name === TOKEN_FIELD) refuse(`cannot name a field "${TOKEN_FIELD}".`);
    }
    if (files.some((name) => Object.hasOwn(form.fields, name))) {
      refuse('declares a key both as a text field and as a file.');
    }
    forms.set(id, form);
  }
  const keys = Promise.all(
    secrets.map((secret) =>
      crypto.subtle.importKey(
        'raw',
        secret,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify'],
      ),
    ),
  );
  const allowedOrigins = [
    ...(access.security?.allowedOrigins ?? []),
    ...(options.allowedOrigins ?? []),
  ];

  const { sessionId } = options;
  if (sessionId !== 'none' && typeof sessionId !== 'function') {
    throw new Error(
      `CRAFT_FORM_SESSION: createServerForms takes a sessionId function, or 'none' when no token is bound to a session.`,
    );
  }
  const sessionOf = async (request: Request): Promise<string | null> =>
    sessionId === 'none' ? null : ((await sessionId(request)) ?? null);

  /** Every field is delimited by JSON: none can spill into its neighbour. */
  const signed = (
    cookie: string,
    session: string | null,
    functionId: string,
    paths: FormPaths,
    expires: number,
  ) =>
    new TextEncoder().encode(
      JSON.stringify([
        'craft-form',
        VERSION,
        cookie,
        session,
        functionId,
        paths.back,
        paths.page,
        expires,
      ]),
    );

  /** The paths of a token this request may use, else `undefined`. */
  const verify = async (
    token: string,
    cookie: string,
    session: string | null,
    functionId: string,
  ): Promise<FormPaths | undefined> => {
    const [version, expiry, back, page, mac, ...rest] = token.split('.');
    if (version !== VERSION || rest.length > 0) return undefined;
    if (!expiry || !/^\d{1,15}$/.test(expiry) || !back || !page || !mac)
      return undefined;
    const expires = Number(expiry);
    let paths: FormPaths;
    let signature: Uint8Array<ArrayBuffer>;
    try {
      paths = {
        back: new TextDecoder().decode(fromBase64Url(back)),
        page: new TextDecoder().decode(fromBase64Url(page)),
      };
      signature = fromBase64Url(mac);
    } catch {
      return undefined;
    }
    const message = signed(cookie, session, functionId, paths, expires);
    for (const key of await keys) {
      // `verify` compares in constant time.
      if (await crypto.subtle.verify('HMAC', key, signature, message)) {
        return expires > Date.now() ? localPaths(paths) : undefined;
      }
    }
    return undefined;
  };

  const pageOf = (
    cookie: string | undefined,
    session: string | null,
    requested: FormPaths,
    result?: CraftFormResult,
  ): ServerFormPage => {
    const value = cookie ?? randomCookie();
    let issued = false;
    let read = false;
    return {
      form: {
        ...(result ? { result } : {}),
        async token(functionId) {
          if (!forms.has(functionId)) {
            throw new Error(
              `CRAFT_FORM_UNKNOWN: "${functionId}" has a form on this page but no serverForm declaration.`,
            );
          }
          if (read) {
            throw new Error(
              'CRAFT_FORM_HEADERS_READ: page.headers() was read before the page was rendered: its token would go out without its cookie and stay in caches. Read the headers after the render.',
            );
          }
          const paths = localPaths(requested);
          if (paths === undefined) {
            throw new Error(
              'CRAFT_FORM_RETURN_PATH: the page and the path to return to must be local paths: one leading "/", no "\\" and no control character.',
            );
          }
          issued = true;
          const expires = Date.now() + ttlMs;
          const [current] = await keys;
          const mac = await crypto.subtle.sign(
            'HMAC',
            current as CryptoKey,
            signed(value, session, functionId, paths, expires),
          );
          return [
            VERSION,
            expires,
            toBase64Url(new TextEncoder().encode(paths.back)),
            toBase64Url(new TextEncoder().encode(paths.page)),
            toBase64Url(new Uint8Array(mac)),
          ].join('.');
        },
      },
      headers(init) {
        read = true;
        const headers = new Headers(init);
        if (issued || result) headers.set('cache-control', CACHE);
        if (issued && cookie === undefined) {
          headers.append('set-cookie', cookieHeader(value));
        }
        return headers;
      },
    };
  };

  const bodyLimit = (id: string): number => {
    const form = forms.get(id);
    const files = access.fileLimit(id);
    return (
      access.bodyLimit(id) ??
      (form && files
        ? files.bytes + (Object.keys(form.fields).length + 1) * PART_ALLOWANCE
        : access.maxBodyBytes)
    );
  };

  const originAllowed = (request: Request): boolean => {
    if (access.security?.mode === 'off') return true;
    const site = request.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') return false;
    const origin = request.headers.get('origin');
    // A form post is a "simple request": one of the two has to say where from.
    if (!origin) return site === 'same-origin';
    return (
      origin === new URL(request.url).origin || allowedOrigins.includes(origin)
    );
  };

  const answer = (
    status: number,
    message: string,
    headers: Record<string, string> = {},
  ): Response =>
    new Response(message, {
      status,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': CACHE,
        'x-content-type-options': 'nosniff',
        ...headers,
      },
    });
  const unreadable = () => answer(400, 'The form could not be read.');
  const oversized = () => answer(413, 'The form is too large.');
  const outdated = () =>
    answer(403, 'The form has expired. Reload the page and send it again.');
  const failed = () => answer(500, 'The form could not be processed.');

  /** Everything the URL and the headers decide, before a byte of the body. */
  const beforeBody = (request: Request) => {
    if (request.method !== 'POST') {
      return answer(405, 'Method not allowed.', { allow: 'POST' });
    }
    const id = new URL(request.url).searchParams.get('craft-function') ?? '';
    const form = forms.get(id);
    if (!form) return unreadable();
    const files = ɵserverForms.declaredFiles(form.definition);
    const type = request.headers.get('content-type') ?? '';
    const boundary = files
      ? ɵserverForms.multipartBoundary(request)
      : undefined;
    if (
      files
        ? boundary === undefined || !/^\s*multipart\/form-data\s*;/i.test(type)
        : !/^\s*application\/x-www-form-urlencoded\s*(?:;|$)/i.test(type)
    ) {
      return answer(415, 'Unsupported content type.');
    }
    if (!originAllowed(request)) {
      return answer(403, 'The request origin is not allowed.');
    }
    // No cookie, no valid token: not worth reading the body.
    const cookie = cookieOf(request);
    if (cookie === undefined) return outdated();
    const limit = bodyLimit(id);
    if (Number(request.headers.get('content-length') ?? 0) > limit) {
      return oversized();
    }
    return { id, form, files, boundary, cookie, limit };
  };

  /** The log of the server: names only, never a message that may quote input. */
  const report = (request: Request, functionId: string, error?: unknown) =>
    ɵlogRequestFailure(request, 'craft.form.failed', {
      ...(forms.has(functionId) ? { functionId } : {}),
      ...(error instanceof Error ? { error: error.name } : {}),
    });

  const receive = async (request: Request): Promise<ServerFormOutcome> => {
    const reject = (response: Response): ServerFormOutcome => ({
      type: 'refused',
      response: ɵserverForms.refuseUnread(request, response),
    });
    const invalidForm = () => reject(unreadable());
    const tooLarge = () => reject(oversized());
    const expired = () => reject(outdated());

    const checked = beforeBody(request);
    if (checked instanceof Response) return reject(checked);
    const { id, form, files, boundary, cookie, limit } = checked;
    const definition = form.definition;
    const fileLimit = access.fileLimit(id);

    const large = files !== undefined || limit > access.maxBodyBytes;
    const admission = await access.admit(request, definition, large);
    if ('refused' in admission) {
      if (admission.refused === 'overloaded') {
        return reject(
          answer(503, 'The server is busy.', { 'retry-after': '1' }),
        );
      }
      if (admission.refused !== 'failed') {
        return reject(answer(403, 'Not allowed.'));
      }
      report(request, id);
      return reject(failed());
    }
    try {
      let entries: [string, string | Blob][];
      try {
        if (boundary !== undefined) {
          const data = await ɵserverForms.readLimitedForm(
            request,
            boundary,
            {
              bytes: limit,
              delimiters:
                (fileLimit?.parts ?? 0) +
                Object.keys(form.fields).length +
                SPARE_PARTS,
            },
            admission.signal,
          );
          if (typeof data === 'symbol') {
            return data === ɵserverForms.BODY_TOO_LARGE
              ? tooLarge()
              : invalidForm();
          }
          entries = [];
          data.forEach((value, name) => entries.push([name, value]));
        } else {
          const text = await ɵserverForms.readLimitedBody(
            request,
            limit,
            admission.signal,
          );
          if (typeof text === 'symbol') return tooLarge();
          entries = [...new URLSearchParams(text)];
        }
      } catch {
        return admission.signal.aborted
          ? reject(answer(408, 'The form took too long to arrive.'))
          : invalidForm();
      }

      const tokens = entries.filter(([name]) => name === TOKEN_FIELD);
      if (tokens.length > 1) return invalidForm();
      const token = tokens[0]?.[1];
      const session = await sessionOf(request);
      const paths =
        typeof token === 'string'
          ? await verify(token, cookie, session, id)
          : undefined;
      if (paths === undefined) return expired();

      const texts = new Map<string, string[]>();
      const received = new Map<string, Blob[]>();
      let textBytes = 0;
      for (const [name, value] of entries) {
        if (name === TOKEN_FIELD) continue;
        if (Object.hasOwn(form.fields, name)) {
          if (typeof value !== 'string') return invalidForm();
          const list = texts.get(name) ?? [];
          if (list.length > 0 && form.fields[name] !== 'list') {
            return invalidForm();
          }
          // Browsers send line breaks as CRLF.
          const normalized = value.replaceAll('\r\n', '\n');
          textBytes += new TextEncoder().encode(normalized).byteLength;
          list.push(normalized);
          texts.set(name, list);
          continue;
        }
        const field = files && Object.hasOwn(files, name) && files[name];
        if (!field) return invalidForm();
        // A file input left empty still sends a part, with no name and no byte;
        // some clients write it without a `filename`, which reads as a text.
        if (
          typeof value === 'string'
            ? value === ''
            : value.size === 0 && (value as File).name === ''
        ) {
          continue;
        }
        if (typeof value === 'string') return invalidForm();
        const list = received.get(name) ?? [];
        if (list.length > 0 && !field.multiple) return invalidForm();
        list.push(value);
        received.set(name, list);
      }
      // What a JSON call may hold, the texts of a form may hold too.
      if (textBytes > (access.bodyLimit(id) ?? access.maxBodyBytes)) {
        return tooLarge();
      }

      const input = Object.fromEntries<unknown>([
        ...Object.entries(form.fields).flatMap(
          ([name, kind]): [string, unknown][] => {
            const list = texts.get(name);
            if (kind === 'list') return [[name, list ?? []]];
            return list ? [[name, list[0]]] : [];
          },
        ),
        ...[...received].map(([name, list]): [string, unknown] => [
          name,
          list.length === 1 ? list[0] : list,
        ]),
      ]);

      try {
        await access.run(id, input, request.signal, admission.onWork);
      } catch (error) {
        const failure = describe(error, form, texts);
        if (!failure) {
          if (error instanceof ServerFunctionPermissionError) {
            return reject(answer(403, 'Not allowed.'));
          }
          report(request, id, error);
          return reject(failed());
        }
        return {
          type: 'invalid',
          status: failure.status,
          path: paths.page,
          page: pageOf(cookie, session, paths, {
            functionId: id,
            status: failure.status,
            errors: failure.errors,
            values: Object.fromEntries(
              [...texts].flatMap(([name, list]) => {
                const kind = form.fields[name];
                if (kind === 'password') return [];
                return [[name, kind === 'list' ? list : (list[0] as string)]];
              }),
            ),
            ...(failure.error ? { error: failure.error } : {}),
          }),
        };
      }
      return {
        type: 'redirect',
        response: new Response(null, {
          status: 303,
          headers: { location: paths.back, 'cache-control': CACHE },
        }),
      };
    } finally {
      admission.done();
    }
  };

  return {
    path: CRAFT_FORM_ENDPOINT,
    bodyLimit: (request) =>
      bodyLimit(new URL(request.url).searchParams.get('craft-function') ?? ''),
    async page(request, pageOptions) {
      const url = new URL(request.url);
      // A request for `//site` is for a path of this origin: never `//site`.
      const page = `${url.pathname}${url.search}`.replace(/^\/+/, '/');
      return pageOf(cookieOf(request), await sessionOf(request), {
        page,
        back: pageOptions?.returnPath ?? page,
      });
    },
    refuseBeforeBody(request) {
      const checked = beforeBody(request);
      return checked instanceof Response ? checked : undefined;
    },
    async handle(request) {
      try {
        return await receive(request);
      } catch (error) {
        // Nothing of an unexpected failure reaches the sender.
        report(
          request,
          new URL(request.url).searchParams.get('craft-function') ?? '',
          error,
        );
        return {
          type: 'refused',
          response: ɵserverForms.refuseUnread(request, failed()),
        };
      }
    },
    rotate: () => cookieHeader(randomCookie()),
  };
}

/** What a page may show of a refused call; `undefined` shows nothing. */
function describe(
  error: unknown,
  form: ServerForm,
  texts: ReadonlyMap<string, readonly string[]>,
):
  | {
      status: number;
      errors: CraftFormResult['errors'];
      error?: CraftFormResult['error'];
    }
  | undefined {
  // A schema or a business error may quote what it received: a password does
  // not come back, however its case or spaces were changed.
  const fold = (text: string) => text.toLowerCase().replace(/\s+/g, '');
  const passwords = [...texts]
    .filter(([name]) => form.fields[name] === 'password')
    .flatMap(([, list]) => list)
    .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)])
    .map(fold)
    .filter((value) => value !== '');
  const shown = (message: string) => {
    const folded = fold(message);
    return passwords.some((value) => folded.includes(value))
      ? 'Invalid value.'
      : message;
  };
  if (error instanceof ServerFunctionInputError) {
    const general: string[] = [];
    const fields = new Map<string, string[]>();
    for (const issue of error.issues as readonly {
      readonly message: string;
      readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[];
    }[]) {
      const message = shown(issue.message);
      const [head] = issue.path ?? [];
      const key = typeof head === 'object' ? head.key : head;
      if (typeof key !== 'string') general.push(message);
      else fields.set(key, [...(fields.get(key) ?? []), message]);
    }
    return {
      status: 422,
      errors: { form: general, fields: Object.fromEntries(fields) },
    };
  }
  if (error instanceof ServerFunctionFileError) {
    const message = shown(error.message);
    return {
      status: 422,
      errors: error.field
        ? { form: [], fields: { [error.field]: [message] } }
        : { form: [message], fields: {} },
    };
  }
  const exposed = ɵserverForms.exposedFailure(error, form.definition);
  if (!exposed) return undefined;
  const { _tag, code, message } = exposed.error;
  return {
    status: exposed.status,
    errors: { form: [shown(String(message))], fields: {} },
    error: { _tag: String(_tag), code: String(code) },
  };
}

/** Where a success goes, and the page a refused input renders again. */
type FormPaths = Readonly<{ back: string; page: string }>;

/** Both paths as they resolve on this origin, or `undefined`. */
function localPaths(paths: FormPaths): FormPaths | undefined {
  const back = localPath(paths.back);
  const page = localPath(paths.page);
  return back === undefined || page === undefined ? undefined : { back, page };
}

/** `path` as it resolves on this origin, when it can only designate it. */
function localPath(path: string): string | undefined {
  const local = (candidate: string) =>
    /^\/(?!\/)/.test(candidate) &&
    !candidate.includes('\\') &&
    // oxlint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(candidate);
  if (!local(path)) return undefined;
  const base = 'http://craft.invalid';
  const url = new URL(path, base);
  if (url.origin !== base) return undefined;
  // Resolving `/.//site` gives `//site`: the result is checked too.
  const resolved = `${url.pathname}${url.search}`;
  return local(resolved) ? resolved : undefined;
}

function requiredSecret(secret: string | undefined): Uint8Array<ArrayBuffer> {
  const bytes = new TextEncoder().encode(secret ?? '');
  if (bytes.byteLength < MIN_SECRET_BYTES) {
    throw new Error(
      `CRAFT_FORM_SECRET: a form secret of at least ${MIN_SECRET_BYTES} bytes is required, for example from \`openssl rand -base64 48\`.`,
    );
  }
  return bytes;
}

function randomCookie(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function cookieHeader(value: string): string {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

function cookieOf(request: Request): string | undefined {
  for (const pair of (request.headers.get('cookie') ?? '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator < 0 || pair.slice(0, separator).trim() !== COOKIE) continue;
    const value = pair.slice(separator + 1).trim();
    return COOKIE_VALUE.test(value) ? value : undefined;
  }
  return undefined;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
