import assert from "node:assert/strict";
import test from "node:test";
import type { NotebookSnapshotMessage } from "../src/notebook-bridge.ts";
import { BRIDGE_CHANNEL } from "../src/types.ts";

const NOTEBOOK_ID = "c9d65c5e-0e9b-4561-a86d-0688f036626d";
const RPC_URL = "https://gemini.google.com/_/BardChatUi/data/batchexecute";

function requestBody(resource: string | null = `notebooks/${NOTEBOOK_ID}`): string {
  return new URLSearchParams({
    "f.req": JSON.stringify([
      [["MaZiqc", JSON.stringify([10, null, [null, null, 1, resource, 1]]), null, "generic"]],
    ]),
  }).toString();
}

function responseBody(empty = false): string {
  const rows = empty
    ? null
    : [
        [
          "c_0000000000000001",
          "Chat 1",
          null,
          null,
          null,
          [1_800_000_000, 0],
          null,
          `notebooks/${NOTEBOOK_ID}`,
        ],
      ];
  const chunk = JSON.stringify([
    ["wrb.fr", "MaZiqc", JSON.stringify([null, null, rows]), null, null, null, "generic"],
  ]);
  return `)]}'\n\n${chunk.length}\n${chunk}\n`;
}

class MockXhr extends EventTarget {
  public status = 0;
  public responseText = "";
  public method = "";
  public url = "";
  public sentBody: unknown;
  public failNextSend = false;

  public open(method: string, url: string | URL): void {
    this.method = method;
    this.url = String(url);
    this.status = 0;
    this.responseText = "";
  }

  public send(body?: unknown): void {
    if (this.failNextSend) {
      this.failNextSend = false;
      throw new Error("simulated send failure");
    }
    this.sentBody = body;
  }

  public abort(): void {
    this.status = 0;
    this.dispatchEvent(new Event("abort"));
    this.dispatchEvent(new Event("loadend"));
  }

  public complete(body: string): void {
    this.status = 200;
    this.responseText = body;
    this.dispatchEvent(new Event("load"));
    this.dispatchEvent(new Event("loadend"));
  }
}

test("main-world network capture", { timeout: 5000 }, async (t) => {
  const publications: unknown[] = [];
  const listeners = new Map<string, (event: MessageEvent<unknown>) => void>();
  let onPublish: ((message: unknown) => void) | undefined;
  let receivedRequestBody: string | undefined;
  let nativePromise: Promise<Response> | undefined;
  let nativeResponse: Response | undefined;
  const nativeFetch: typeof fetch = (input, init) => {
    if (input instanceof Request) {
      assert.equal(input.bodyUsed, false, "interceptor must not consume the application's request");
    }
    nativePromise = (async () => {
      receivedRequestBody = input instanceof Request ? await input.text() : String(init?.body);
      nativeResponse = new Response(responseBody(), { status: 200 });
      return nativeResponse;
    })();
    return nativePromise;
  };
  const locationMock = {
    origin: "https://gemini.google.com",
    href: `https://gemini.google.com/notebook/${NOTEBOOK_ID}`,
  };
  const windowMock = {
    location: locationMock,
    fetch: nativeFetch,
    addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void {
      listeners.set(type, listener);
    },
    postMessage(message: unknown, targetOrigin: string): void {
      assert.equal(targetOrigin, locationMock.origin);
      publications.push(message);
      onPublish?.(message);
    },
  };
  const historyMock = { pushState(): void {}, replaceState(): void {} };
  const replacements = {
    window: windowMock,
    location: locationMock,
    history: historyMock,
    XMLHttpRequest: MockXhr,
  };
  const descriptors = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries(replacements)) {
    descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  t.after(() => {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  await import("../src/main-world.ts");

  await t.test("fetch preserves the application's request and response streams", async () => {
    const publication = new Promise<unknown>((resolve) => {
      onPublish = resolve;
    });
    const body = requestBody();
    const request = new Request(RPC_URL, { method: "POST", body });
    const returned = windowMock.fetch(request);
    assert.equal(returned, nativePromise, "the wrapper must return the native fetch promise");
    const response = await returned;
    assert.equal(response, nativeResponse);
    assert.equal(response.bodyUsed, false);
    assert.equal(receivedRequestBody, body);
    assert.equal(await response.text(), responseBody());
    const message = await publication;
    onPublish = undefined;
    const expected: NotebookSnapshotMessage = {
      type: "notebook-snapshot",
      notebookId: NOTEBOOK_ID,
      chats: [{ id: "0000000000000001", title: "Chat 1", updatedAt: 1_800_000_000_000 }],
      startedAt: 0,
    };
    assert.ok(typeof message === "object" && message !== null && "startedAt" in message);
    assert.equal(typeof message.startedAt, "number");
    assert.deepEqual(message, {
      channel: BRIDGE_CHANNEL,
      ...expected,
      startedAt: message.startedAt,
    });
  });

  await t.test("content-ready replays a complete snapshot captured before content startup", () => {
    const original = publications[0];
    const listener = listeners.get("message");
    assert.ok(listener);
    const ready = new MessageEvent("message", {
      origin: locationMock.origin,
      data: { channel: BRIDGE_CHANNEL, type: "content-ready" },
    });
    Object.defineProperty(ready, "source", { value: windowMock });
    listener(ready);
    assert.equal(publications.length, 2);
    assert.deepEqual(publications[1], original);
  });

  await t.test("aborted or failed XHR reuse cannot publish a later global empty response", () => {
    const count = publications.length;
    const xhr = new MockXhr();
    xhr.open("POST", RPC_URL);
    xhr.send(requestBody());
    xhr.abort();
    xhr.open("POST", RPC_URL);
    xhr.send(requestBody(null));
    xhr.complete(responseBody(true));
    assert.equal(publications.length, count);

    xhr.open("POST", RPC_URL);
    xhr.failNextSend = true;
    assert.throws(() => xhr.send(requestBody()), /simulated send failure/);
    xhr.open("POST", RPC_URL);
    xhr.send(requestBody(null));
    xhr.complete(responseBody(true));
    assert.equal(publications.length, count);

    xhr.open("POST", RPC_URL);
    xhr.send(requestBody());
    xhr.complete(responseBody());
    assert.equal(publications.length, count + 1);
  });
});
