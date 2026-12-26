/**
 * Files of a server function: their declaration, shared by both sides, and the
 * checks the server applies to what it receives.
 */

type FileFieldCommonOptions = Readonly<{
  /** Largest size of one file, in bytes. */
  maxBytes: number;
  /**
   * Types the field takes, as `image/png` or `image/*`. A first filter on what
   * the sender declares, never a guarantee about the content.
   */
  accept?: readonly string[];
  optional?: boolean;
}>;

export type FileFieldOptions = FileFieldCommonOptions &
  (
    | Readonly<{ multiple?: false; maxFiles?: never }>
    | Readonly<{ multiple: true; maxFiles: number }>
  );

export type FileField<Options extends FileFieldOptions = FileFieldOptions> =
  Options;

export type ServerFunctionFiles = Readonly<Record<string, FileField>>;

/** Declares one file field of a server function. */
export function fileField<const Options extends FileFieldOptions>(
  options: Options,
): FileField<Options> {
  return Object.freeze({ ...options });
}

/**
 * A file received by a server function.
 *
 * `declaredName` and `declaredType` are what the sender claims. Craft never
 * builds a path or a header from them, and never takes a security decision on
 * them.
 */
export type ServerFunctionFile = Readonly<{
  declaredName: string;
  declaredType: string;
  size: number;
  stream: () => ReadableStream<Uint8Array>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}>;

export function ɵserverFunctionFile(file: Blob): ServerFunctionFile {
  return Object.freeze({
    declaredName: 'name' in file ? String(file.name) : '',
    declaredType: file.type,
    size: file.size,
    stream: () => file.stream(),
    arrayBuffer: () => file.arrayBuffer(),
  });
}

type OptionalFileKeys<Files> = {
  [Key in keyof Files]: Files[Key] extends { readonly optional: true }
    ? Key
    : never;
}[keyof Files];

type ClientFileValue<Field> = Field extends { readonly multiple: true }
  ? readonly File[]
  : File;

/** What the caller adds to the input of a function that declares `files`. */
export type ServerFunctionFileInputs<Files> = {
  readonly [Key in Exclude<
    keyof Files,
    OptionalFileKeys<Files>
  >]: ClientFileValue<Files[Key]>;
} & {
  readonly [Key in OptionalFileKeys<Files>]?: ClientFileValue<Files[Key]>;
};

/** What the handler reads under `files`. */
export type ServerFunctionReceivedFiles<Files> = {
  readonly [Key in keyof Files]: Files[Key] extends { readonly multiple: true }
    ? readonly ServerFunctionFile[]
    : Files[Key] extends { readonly optional: true }
      ? ServerFunctionFile | undefined
      : ServerFunctionFile;
};

export type ServerFunctionFileErrorCode =
  | 'CRAFT_SERVER_FUNCTION_FILE_EXPECTED'
  | 'CRAFT_SERVER_FUNCTION_FILE_FIELD_UNKNOWN'
  | 'CRAFT_SERVER_FUNCTION_FILE_MISSING'
  | 'CRAFT_SERVER_FUNCTION_FILE_TOO_LARGE'
  | 'CRAFT_SERVER_FUNCTION_FILE_TYPE_NOT_ACCEPTED'
  | 'CRAFT_SERVER_FUNCTION_TOO_MANY_FILES';

const FILE_ERRORS: Readonly<
  Record<
    ServerFunctionFileErrorCode,
    { readonly status: number; readonly message: string }
  >
> = {
  CRAFT_SERVER_FUNCTION_FILE_EXPECTED: {
    status: 400,
    message: 'This field only takes a file.',
  },
  CRAFT_SERVER_FUNCTION_FILE_FIELD_UNKNOWN: {
    status: 400,
    message: 'The request carries a part the function does not declare.',
  },
  CRAFT_SERVER_FUNCTION_FILE_MISSING: {
    status: 400,
    message: 'A required file is missing.',
  },
  CRAFT_SERVER_FUNCTION_FILE_TOO_LARGE: {
    status: 413,
    message: 'A file is larger than its field allows.',
  },
  CRAFT_SERVER_FUNCTION_FILE_TYPE_NOT_ACCEPTED: {
    status: 415,
    message: 'A file declares a type its field does not accept.',
  },
  CRAFT_SERVER_FUNCTION_TOO_MANY_FILES: {
    status: 400,
    message: 'A field received more files than it allows.',
  },
};

/**
 * A refused file. It names the declared field only: never a file name, a
 * content, or a part name chosen by the sender.
 */
export class ServerFunctionFileError extends Error {
  readonly code: ServerFunctionFileErrorCode;
  readonly status: number;
  readonly field: string | undefined;

  constructor(code: ServerFunctionFileErrorCode, field?: string) {
    super(FILE_ERRORS[code].message);
    this.name = 'ServerFunctionFileError';
    this.code = code;
    this.status = FILE_ERRORS[code].status;
    this.field = field;
  }
}

const FIELD_NAME = /^(?!__proto__$)[A-Za-z_$][\w$]*$/;
const ACCEPTED_TYPE = /^[\w.+-]+\/(?:[\w.+-]+|\*)$/;

const isCount = (value: unknown): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Refuses at start-up a declaration that could not be enforced. */
export function assertServerFunctionFiles(
  id: string,
  files: ServerFunctionFiles,
): void {
  const refuse = (reason: string): never => {
    throw new Error(`Server function "${id}": ${reason}`);
  };
  const fields = Object.entries(files);
  if (fields.length === 0) refuse('`files` declares no field.');
  for (const [name, field] of fields) {
    if (!FIELD_NAME.test(name)) refuse('a file field must be an identifier.');
    if (!isCount(field.maxBytes))
      refuse(`files.${name}.maxBytes must be a positive integer.`);
    if (field.multiple && !isCount(field.maxFiles))
      refuse(`files.${name}.maxFiles must be a positive integer.`);
    if (field.accept?.some((type) => !ACCEPTED_TYPE.test(type)))
      refuse(`files.${name}.accept takes types such as image/png or image/*.`);
  }
}

/** The most files a call may carry, and their largest total size. */
export function serverFunctionFilesCapacity(files: ServerFunctionFiles): {
  readonly count: number;
  readonly bytes: number;
} {
  let count = 0;
  let bytes = 0;
  for (const field of Object.values(files)) {
    const most = field.multiple ? field.maxFiles : 1;
    count += most;
    bytes += most * field.maxBytes;
  }
  return { count, bytes };
}

/**
 * Splits the input of one call into the business input and the checked files.
 * The one place files are validated, for HTTP and in-process calls alike.
 */
export function receiveServerFunctionFiles(
  declared: ServerFunctionFiles,
  input: unknown,
): {
  readonly input: unknown;
  readonly files: Readonly<Record<string, unknown>>;
} {
  const rest: Record<string, unknown> =
    typeof input === 'object' && input !== null && !Array.isArray(input)
      ? { ...input }
      : {};
  const files: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(declared)) {
    const value = Object.hasOwn(rest, name) ? rest[name] : undefined;
    delete rest[name];
    const list: readonly unknown[] =
      value === undefined ? [] : Array.isArray(value) ? value : [value];
    if (list.length > (field.multiple ? field.maxFiles : 1)) {
      throw new ServerFunctionFileError(
        'CRAFT_SERVER_FUNCTION_TOO_MANY_FILES',
        name,
      );
    }
    if (list.length === 0 && !field.optional) {
      throw new ServerFunctionFileError(
        'CRAFT_SERVER_FUNCTION_FILE_MISSING',
        name,
      );
    }
    const received = list.map((file) => checkFile(name, field, file));
    files[name] = field.multiple ? Object.freeze(received) : received[0];
  }
  return {
    input: typeof input === 'object' && input !== null ? rest : input,
    files: Object.freeze(files),
  };
}

function checkFile(
  name: string,
  field: FileField,
  file: unknown,
): ServerFunctionFile {
  if (!(file instanceof Blob)) {
    throw new ServerFunctionFileError(
      'CRAFT_SERVER_FUNCTION_FILE_EXPECTED',
      name,
    );
  }
  if (file.size > field.maxBytes) {
    throw new ServerFunctionFileError(
      'CRAFT_SERVER_FUNCTION_FILE_TOO_LARGE',
      name,
    );
  }
  const type = file.type.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  const accepted = field.accept?.some((candidate) => {
    const expected = candidate.toLowerCase();
    return expected.endsWith('/*')
      ? type.startsWith(expected.slice(0, -1))
      : type === expected;
  });
  if (accepted === false) {
    throw new ServerFunctionFileError(
      'CRAFT_SERVER_FUNCTION_FILE_TYPE_NOT_ACCEPTED',
      name,
    );
  }
  return ɵserverFunctionFile(file);
}
