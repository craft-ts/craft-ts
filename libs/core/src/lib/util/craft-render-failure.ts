import type { CraftSsrRuntime } from '../craft-ssr';
import { CraftErrorHandler } from '../host/craft-compat';
import type { CraftInjector } from '../host/craft-injector';

/**
 * Fails the server render under way with `error`: a navigation broke and the
 * application has nothing to show for it. Does nothing elsewhere.
 *
 * @internal
 */
export function ɵfailCraftRender(
  runtime: CraftSsrRuntime | null,
  error: unknown,
): void {
  runtime?.track('navigation failure', Promise.reject<unknown>(error));
}

type ErrorHandling = { handleError(error: unknown): void };

/** A native injector says what it declares. */
type Declaring = {
  ɵdeclared?(
    token: object,
  ):
    | { useValue: ErrorHandling }
    | { useFactory(injector: CraftInjector): ErrorHandling }
    | undefined;
};

/**
 * The application's `CraftErrorHandler`, as one server render calls it. A handler
 * that throws fails that render: left uncaught, what it throws stops a Node
 * process.
 *
 * @internal
 */
export function ɵguardCraftErrorHandler(
  /** Read for what the application declares: nothing is built from it. */
  application: CraftInjector & Declaring,
  rendering: () => CraftInjector,
  runtime: CraftSsrRuntime,
): object {
  const declared = application.ɵdeclared?.(CraftErrorHandler);
  return {
    provide: CraftErrorHandler,
    useFactory: () => {
      const handler = !declared
        ? new CraftErrorHandler()
        : 'useValue' in declared
          ? declared.useValue
          : declared.useFactory(rendering());
      return {
        handleError: (error: unknown): void => {
          try {
            handler.handleError(error);
          } catch (thrown) {
            ɵfailCraftRender(runtime, error);
            console.error(thrown);
          }
        },
        // What this render has said of its failed sources: see `craft-error`.
        ɵreported: new WeakSet<Error>(),
      };
    },
  };
}
