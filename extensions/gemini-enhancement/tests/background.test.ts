import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyStore } from "../src/storage.ts";
import type {
  StoreMutationRequest,
  StoreMutationResponse,
  StoreOperation,
} from "../src/store-operations.ts";
import type { DockStoreData } from "../src/types.ts";

type MessageHandler = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: StoreMutationResponse) => void,
) => boolean | undefined;

function senderForTab(id: number): chrome.runtime.MessageSender {
  return {
    id: "test-extension",
    tab: {
      id,
      index: id,
      windowId: 1,
      active: false,
      highlighted: false,
      selected: false,
      pinned: false,
      frozen: false,
      incognito: false,
      discarded: false,
      autoDiscardable: true,
      groupId: -1,
      url: "https://gemini.google.com/app",
    },
  };
}

test("background storage message handling", { timeout: 5000 }, async (t) => {
  let handler: MessageHandler | undefined;
  let persisted: Record<string, DockStoreData> = { gnd_store_v4: createEmptyStore() };
  let failNextSave = false;

  const chromeMock = {
    runtime: {
      id: "test-extension",
      onMessage: {
        addListener(listener: MessageHandler): void {
          handler = listener;
        },
      },
    },
    storage: {
      local: {
        async get(): Promise<Record<string, DockStoreData>> {
          return structuredClone(persisted);
        },
        async set(next: Record<string, DockStoreData>): Promise<void> {
          if (failNextSave) {
            failNextSave = false;
            throw new Error("simulated write failure");
          }
          persisted = { ...persisted, ...structuredClone(next) };
        },
        async remove(keys: string[]): Promise<void> {
          for (const key of keys) {
            delete persisted[key];
          }
        },
      },
    },
    action: { onClicked: { addListener(): void {} } },
    commands: { onCommand: { addListener(): void {} } },
  };

  const originalChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
  Object.defineProperty(globalThis, "chrome", { configurable: true, value: chromeMock });
  t.after(() => {
    if (originalChrome) {
      Object.defineProperty(globalThis, "chrome", originalChrome);
    } else {
      Reflect.deleteProperty(globalThis, "chrome");
    }
  });

  // Import the real entry point after installing the worker's Chrome API surface.
  await import("../src/background.ts");
  assert.ok(handler);
  const backgroundHandler = handler;

  function request(tabId: number, operations: StoreOperation[]): Promise<StoreMutationResponse> {
    const message: StoreMutationRequest = { type: "gnd-mutate-store", operations };
    return new Promise((resolve) => {
      assert.equal(backgroundHandler(message, senderForTab(tabId), resolve), true);
    });
  }

  await t.test("concurrent messages from different tabs preserve every notebook", async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, id) =>
        request(id, [
          {
            type: "upsert-notebooks",
            notebooks: [{ id: `notebook-${id}`, title: `Notebook ${id}` }],
          },
        ]),
      ),
    );

    assert.ok(results.every((response) => response.ok));
    const stored = persisted.gnd_store_v4;
    assert.ok(stored);
    assert.equal(Object.keys(stored.notebooks).length, 40);
    for (let id = 0; id < 40; id++) {
      assert.equal(stored.notebooks[`notebook-${id}`]?.title, `Notebook ${id}`);
    }
  });

  await t.test(
    "a failed write reports its error and does not poison the shared queue",
    async () => {
      failNextSave = true;
      const [failed, recovered] = await Promise.all([
        request(1, [{ type: "toggle-setting", setting: "pinned" }]),
        request(2, [{ type: "toggle-setting", setting: "debug" }]),
      ]);

      assert.deepEqual(failed, { ok: false, error: "simulated write failure" });
      assert.equal(recovered.ok, true);
      const stored = persisted.gnd_store_v4;
      assert.ok(stored);
      assert.equal(stored.pinned, false);
      assert.equal(stored.debug, true);
      assert.equal(Object.keys(stored.notebooks).length, 40);
    },
  );
});
