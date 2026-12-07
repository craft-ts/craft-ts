import {
  getQuickJS,
  shouldInterruptAfterDeadline,
  type QuickJSContext,
  type QuickJSDeferredPromise,
  type QuickJSHandle,
} from 'quickjs-emscripten';

/** One host function the sandboxed code can await, JSON in and JSON out. */
export type SandboxFunction = (input: unknown) => Promise<unknown> | unknown;

/** Namespaces exposed as sandbox globals: `{ session: { story: fn } }`. */
export type SandboxApi = Readonly<
  Record<string, Readonly<Record<string, SandboxFunction>>>
>;

export type SandboxLimits = Readonly<{
  /** Wall-clock budget for the whole run, host calls included. */
  timeoutMs: number;
  /** Heap limit of the interpreter. */
  memoryBytes: number;
  /** `console.log` output kept, in characters. */
  maxLogChars: number;
  /** Serialized size of the value the code returns, in characters. */
  maxResultChars: number;
}>;

export const DEFAULT_SANDBOX_LIMITS: SandboxLimits = {
  timeoutMs: 30_000,
  memoryBytes: 64 * 1024 * 1024,
  maxLogChars: 8_000,
  maxResultChars: 20_000,
};

export type SandboxOutcome =
  | Readonly<{
      ok: true;
      result: unknown;
      logs: readonly string[];
      truncated: boolean;
      hostCalls: number;
    }>
  | Readonly<{
      ok: false;
      error: string;
      logs: readonly string[];
      hostCalls: number;
    }>;

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Run an async JavaScript function in a fresh QuickJS (WebAssembly)
 * interpreter. The interpreter has no network, file system, process or
 * environment: its only reach is the namespaces in `api`, and every value that
 * crosses the boundary is serialized as JSON. A new interpreter is created and
 * disposed per call, so nothing leaks from one run to the next.
 *
 * `code` is the source of an async function expression, for example
 * `async () => { const story = await session.story(); return story.steps.length; }`.
 */
export async function runInSandbox(
  code: string,
  api: SandboxApi,
  limits: Partial<SandboxLimits> = {},
  /** Trusted source evaluated before `code`, to define extra globals. */
  prelude?: string,
): Promise<SandboxOutcome> {
  const budget = { ...DEFAULT_SANDBOX_LIMITS, ...limits };
  const logs: string[] = [];
  let logChars = 0;
  let truncated = false;
  let hostCalls = 0;

  const QuickJS = await getQuickJS();
  const runtime = QuickJS.newRuntime();
  const deadline = Date.now() + budget.timeoutMs;
  runtime.setMemoryLimit(budget.memoryBytes);
  runtime.setMaxStackSize(512 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline));
  const vm = runtime.newContext();
  // Promises handed to the code that the host never settled (a timeout, an
  // interrupted run) must be released, or the runtime refuses to close.
  const deferreds = new Set<QuickJSDeferredPromise>();
  let program: QuickJSHandle | undefined;

  const pump = (): void => {
    if (!runtime.alive) return;
    const executed = runtime.executePendingJobs();
    if (executed.error) executed.error.dispose();
  };

  try {
    installConsole(vm, (line) => {
      if (logChars >= budget.maxLogChars) {
        truncated = true;
        return;
      }
      const room = budget.maxLogChars - logChars;
      logs.push(line.length > room ? `${line.slice(0, room)}…` : line);
      logChars += line.length;
    });
    installHostBridge(vm, api, pump, deferreds, () => {
      hostCalls += 1;
    });

    if (prelude) {
      const prepared = vm.evalCode(prelude, 'prelude-extra.js');
      if (prepared.error)
        return {
          ok: false,
          error: describe(vm, prepared.error),
          logs,
          hostCalls,
        };
      prepared.value.dispose();
    }
    const evaluated = vm.evalCode(`(${code})()`, 'sandbox.js');
    if (evaluated.error) {
      const error = describe(vm, evaluated.error);
      return { ok: false, error, logs, hostCalls };
    }
    program = evaluated.value;
    const settled = vm.resolvePromise(program);
    pump();
    const guard = new Promise<never>((_, reject) => {
      const timer = setTimeout(
        () =>
          reject(new Error(`Sandbox timed out after ${budget.timeoutMs} ms.`)),
        Math.max(1, deadline - Date.now()),
      );
      void settled.finally(() => clearTimeout(timer));
    });
    const result = await Promise.race([settled, guard]);
    if (result.error) {
      return { ok: false, error: describe(vm, result.error), logs, hostCalls };
    }
    const text = dumpJson(vm, result.value);
    result.value.dispose();
    if (text.length > budget.maxResultChars) {
      truncated = true;
      return {
        ok: true,
        result: {
          truncated: true,
          note: `The returned value is ${text.length} characters; return less (filter, count, slice) in the code.`,
          preview: text.slice(0, budget.maxResultChars),
        },
        logs,
        truncated,
        hostCalls,
      };
    }
    return {
      ok: true,
      result: text === '' ? undefined : (JSON.parse(text) as unknown),
      logs,
      truncated,
      hostCalls,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      logs,
      hostCalls,
    };
  } finally {
    for (const deferred of deferreds) if (deferred.alive) deferred.dispose();
    if (program?.alive) program.dispose();
    vm.dispose();
    runtime.dispose();
  }
}

function installConsole(
  vm: QuickJSContext,
  write: (line: string) => void,
): void {
  const log = vm.newFunction('log', (...args) => {
    write(
      args
        .map((arg) => {
          const value = vm.dump(arg) as unknown;
          return typeof value === 'string' ? value : safeStringify(value);
        })
        .join(' '),
    );
  });
  const console = vm.newObject();
  for (const name of ['log', 'info', 'warn', 'error', 'debug'])
    vm.setProp(console, name, log);
  vm.setProp(vm.global, 'console', console);
  console.dispose();
  log.dispose();
}

/**
 * `__host(namespace, name, jsonArgument)` returns a promise of a JSON string;
 * the generated namespaces parse it, so the code sees plain objects.
 */
function installHostBridge(
  vm: QuickJSContext,
  api: SandboxApi,
  pump: () => void,
  deferreds: Set<QuickJSDeferredPromise>,
  count: () => void,
): void {
  const bridge = vm.newFunction(
    '__host',
    (namespaceHandle, nameHandle, inputHandle) => {
      const namespace = vm.getString(namespaceHandle);
      const name = vm.getString(nameHandle);
      const raw = vm.getString(inputHandle);
      const deferred = vm.newPromise();
      deferreds.add(deferred);
      const fn =
        Object.hasOwn(api, namespace) && Object.hasOwn(api[namespace]!, name)
          ? api[namespace]![name]
          : undefined;
      count();
      void (async () => {
        if (!fn) throw new Error(`Unknown function ${namespace}.${name}.`);
        return fn(raw === '' ? undefined : (JSON.parse(raw) as unknown));
      })()
        .then(
          (value) => {
            if (!vm.alive) return;
            const text = vm.newString(JSON.stringify(value ?? null));
            deferred.resolve(text);
            text.dispose();
          },
          (error: unknown) => {
            if (!vm.alive) return;
            const failure = vm.newError(
              error instanceof Error ? error.message : String(error),
            );
            deferred.reject(failure);
            failure.dispose();
          },
        )
        .finally(pump);
      return deferred.handle;
    },
  );
  vm.setProp(vm.global, '__host', bridge);
  bridge.dispose();

  const prelude = Object.entries(api)
    .map(([namespace, functions]) => {
      if (!IDENTIFIER.test(namespace))
        throw new Error(`Invalid sandbox namespace "${namespace}".`);
      const members = Object.keys(functions).map((name) => {
        if (!IDENTIFIER.test(name))
          throw new Error(`Invalid sandbox function "${namespace}.${name}".`);
        return `${name}: (input) => host(${JSON.stringify(namespace)}, ${JSON.stringify(name)}, input === undefined ? '' : JSON.stringify(input)).then((text) => JSON.parse(text))`;
      });
      return `globalThis.${namespace} = Object.freeze({ ${members.join(', ')} });`;
    })
    .join('\n');
  // The namespaces close over the bridge, which is then removed from the
  // globals so the code only reaches it through the frozen namespaces.
  const loaded = vm.evalCode(
    `(() => {\nconst host = globalThis.__host;\ndelete globalThis.__host;\n${prelude}\n})();\n${JSON_CLONE_SHIM}`,
    'prelude.js',
  );
  if (loaded.error) {
    const message = describe(vm, loaded.error);
    throw new Error(`Sandbox prelude failed: ${message}`);
  }
  loaded.value.dispose();
}

/**
 * QuickJS has no structuredClone. Everything the sandbox receives is JSON,
 * so a JSON round trip clones it the way the code expects.
 */
const JSON_CLONE_SHIM =
  "if (typeof globalThis.structuredClone !== 'function') globalThis.structuredClone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));";

function dumpJson(vm: QuickJSContext, handle: QuickJSHandle): string {
  const stringify = vm.evalCode(
    '(value) => JSON.stringify(value === undefined ? null : value)',
  );
  if (stringify.error) {
    stringify.error.dispose();
    return 'null';
  }
  const called = vm.callFunction(stringify.value, vm.undefined, handle);
  stringify.value.dispose();
  if (called.error) {
    const message = describe(vm, called.error);
    throw new Error(`The returned value is not JSON-serializable: ${message}`);
  }
  const text = vm.getString(called.value);
  called.value.dispose();
  return text;
}

function describe(vm: QuickJSContext, handle: QuickJSHandle): string {
  const dumped = vm.dump(handle) as unknown;
  handle.dispose();
  if (typeof dumped === 'string') return dumped;
  if (typeof dumped === 'object' && dumped !== null) {
    const { name, message } = dumped as { name?: unknown; message?: unknown };
    if (typeof message === 'string')
      return typeof name === 'string' ? `${name}: ${message}` : message;
  }
  return safeStringify(dumped);
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
