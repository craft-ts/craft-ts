import type { CraftExceptionMarker } from './craft-primitive-registry';
import { craftException, type AnyCraftException } from './craft-exception';
import { enrichResourceException } from './resource-exception';

/** What a replay needs to put the failure of a resource back. */
export type ResourceExceptionReplay = Readonly<{
  /**
   * The exception the resource ends in. Read from the registration on: the
   * public `exception` of the ref does not exist yet at that moment, and a
   * recording that never read the signal would miss refused params.
   */
  exception(): unknown;
  /** Shows a recorded exception, without running the loader. */
  restoreException(marker: CraftExceptionMarker): void;
  /** Before a recorded value or error: the earlier failure is over. */
  clearException(): void;
}>;

/**
 * For a resource without identifier. A replay may run a method again, then
 * restore the recorded outcome before the loader settles: `attempt` gives that
 * loader a setter which stays quiet once something was restored over it.
 */
export function ɵcreateResourceExceptionReplay(options: {
  setLoaderException(
    exception: AnyCraftException | undefined,
    id?: string,
  ): void;
  setParamsException(exception: AnyCraftException | undefined): void;
  /** The resource, read late: it is created after its loader. */
  target(): object;
  currentException(): unknown;
}): ResourceExceptionReplay & {
  attempt(): (exception: AnyCraftException | undefined, id?: string) => void;
} {
  let restorations = 0;
  const clearException = (): void => {
    restorations++;
    options.setParamsException(undefined);
    options.setLoaderException(undefined);
  };
  return {
    exception: options.currentException,
    attempt: () => {
      const startedAt = restorations;
      return (exception, id) => {
        if (startedAt === restorations)
          options.setLoaderException(exception, id);
      };
    },
    clearException,
    restoreException: (marker) => {
      const scope = marker.scope === 'params' ? 'params' : 'loader';
      const exception = enrichResourceException(
        craftException({ _tag: marker.$craftException }, marker.payload),
        { scope },
      );
      // Refused params never reached the loader: the resource is left as it is.
      if (scope === 'params') {
        options.setParamsException(exception);
        return;
      }
      clearException();
      options.setLoaderException(exception);
      (options.target() as { restore(value: undefined): void }).restore(
        undefined,
      );
    },
  };
}
