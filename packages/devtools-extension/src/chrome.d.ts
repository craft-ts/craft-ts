/**
 * The few WebExtension APIs the extension calls, as Chrome and Firefox both
 * expose them on `chrome` (Firefox also as `browser`). Declared here rather
 * than through `@types/chrome`, which the workspace does not install.
 */
declare namespace chrome {
  namespace runtime {
    type Port = import('./shared/port').PortLike;
    function connect(connectInfo: { name: string }): Port;
    const onConnect: import('./shared/port').EventLike<(port: Port) => void>;
    const onMessage: import('./shared/port').EventLike<
      (message: unknown) => void
    >;
  }
  namespace tabs {
    function sendMessage(
      tabId: number,
      message: unknown,
      options?: { frameId?: number },
    ): Promise<unknown>;
    /** Used by the end-to-end test from the worker; no `tabs` permission needed for ids. */
    function query(info: {
      active?: boolean;
      currentWindow?: boolean;
    }): Promise<{ id?: number }[]>;
  }
  namespace devtools {
    namespace inspectedWindow {
      const tabId: number;
    }
    namespace panels {
      function create(
        title: string,
        iconPath: string,
        pagePath: string,
        callback?: (panel: unknown) => void,
      ): void;
    }
  }
}
