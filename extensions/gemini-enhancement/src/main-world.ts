import { BRIDGE_CHANNEL, type BridgeMessage } from "./types.ts";
import {
  NotebookPageCollector,
  parseNotebookRequest,
  parseNotebookResponse,
} from "./notebook-rpc.ts";
import type { NotebookSnapshotMessage } from "./notebook-bridge.ts";

function installNotebookCapture(): void {
  const collector = new NotebookPageCollector();
  const snapshots = new Map<string, NotebookSnapshotMessage>();
  const publish = (snapshot: NotebookSnapshotMessage): void => {
    window.postMessage({ channel: BRIDGE_CHANNEL, ...snapshot }, window.location.origin);
  };
  // MAIN runs at document_start; the content script can finish bootstrapping later.
  window.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data as { channel?: string; type?: string } | null;
    if (data?.channel === BRIDGE_CHANNEL && data.type === "content-ready") {
      for (const snapshot of snapshots.values()) publish(snapshot);
    }
  });

  const prepare = (url: string, body: unknown, startedAt: number) => {
    if (!url.includes("batchexecute")) return null;
    const encoded =
      typeof body === "string" ? body : body instanceof URLSearchParams ? body.toString() : null;
    if (!encoded) return null;
    const request = parseNotebookRequest(encoded);
    return request ? collector.begin(request, startedAt) : null;
  };
  const finish = (context: NonNullable<ReturnType<typeof prepare>>, text: string): void => {
    const page = parseNotebookResponse(text, context);
    if (!page) return;
    const completed = collector.accept(context, page);
    if (!completed) return;
    const message: NotebookSnapshotMessage = { type: "notebook-snapshot", ...completed };
    snapshots.set(message.notebookId, message);
    publish(message);
  };

  const originalFetch = window.fetch;
  window.fetch = function (input, init) {
    const startedAt = performance.timeOrigin + performance.now();
    let context: Promise<ReturnType<typeof prepare>> | null = null;
    // Do not delay or consume the application's request/response streams.
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("batchexecute"))
        context =
          input instanceof Request && init?.body === undefined && url.includes("batchexecute")
            ? input
                .clone()
                .text()
                .then((body) => prepare(url, body, startedAt))
                .catch(() => null)
            : Promise.resolve(prepare(url, init?.body, startedAt));
    } catch {
      /* Preserve native fetch behavior if capture setup fails. */
    }
    const result = originalFetch.call(this, input, init);
    if (!context) return result;
    const pendingContext = context;
    void result
      .then((response) => {
        if (!response.ok) return;
        const copy = response.clone();
        return pendingContext.then(async (request) => {
          if (request) finish(request, await copy.text());
          else await copy.body?.cancel();
        });
      })
      .catch(() => undefined);
    return result;
  };

  const requests = new WeakMap<XMLHttpRequest, string>();
  const cleanup = new WeakMap<XMLHttpRequest, () => void>();
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    async: boolean = true,
    username?: string | null,
    password?: string | null,
  ): void {
    cleanup.get(this)?.();
    originalOpen.call(this, method, url, async, username, password);
    requests.set(this, String(url));
  };
  XMLHttpRequest.prototype.send = function (body): void {
    let context: ReturnType<typeof prepare> = null;
    try {
      context = prepare(requests.get(this) ?? "", body, performance.timeOrigin + performance.now());
    } catch {
      /* Capture must not interfere with the application. */
    }
    if (context) {
      const captured = context;
      const onLoad = (): void => {
        if (this.status < 200 || this.status >= 300) return;
        try {
          finish(captured, this.responseText);
        } catch {
          /* Non-text/error responses are not snapshots. */
        }
      };
      const clear = (): void => {
        this.removeEventListener("load", onLoad);
        this.removeEventListener("loadend", clear);
        cleanup.delete(this);
      };
      cleanup.set(this, clear);
      this.addEventListener("load", onLoad, { once: true });
      this.addEventListener("loadend", clear, { once: true });
    }
    try {
      originalSend.call(this, body);
    } catch (error) {
      cleanup.get(this)?.();
      throw error;
    }
  };
}

const GLOBAL_FLAG = "__geminiNotebookDockMainInstalled__";

function notifyRouteChange(): void {
  const message: BridgeMessage = {
    channel: BRIDGE_CHANNEL,
    type: "route-change",
    href: window.location.href,
  };
  window.postMessage(message, window.location.origin);
}

function installHistoryHooks(): void {
  const originalPushState = history.pushState.bind(history);
  history.pushState = (data: unknown, unused: string, url?: string | URL | null): void => {
    originalPushState(data, unused, url);
    notifyRouteChange();
  };

  const originalReplaceState = history.replaceState.bind(history);
  history.replaceState = (data: unknown, unused: string, url?: string | URL | null): void => {
    originalReplaceState(data, unused, url);
    notifyRouteChange();
  };

  window.addEventListener("popstate", notifyRouteChange);
}

const win = window as unknown as Record<string, unknown>;
if (!win[GLOBAL_FLAG]) {
  win[GLOBAL_FLAG] = true;
  installNotebookCapture();
  installHistoryHooks();
}
