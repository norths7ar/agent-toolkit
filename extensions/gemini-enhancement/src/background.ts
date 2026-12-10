import { createStoreMutator } from "./storage.ts";
import {
  applyStoreOperations,
  type StoreMutationRequest,
  type StoreMutationResponse,
} from "./store-operations.ts";

// Every tab sends deltas here. Only this shared service worker writes the store.
const mutateStore = createStoreMutator();

chrome.runtime.onMessage.addListener(
  (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: StoreMutationResponse) => void,
  ) => {
    if (
      sender.id !== chrome.runtime.id ||
      typeof message !== "object" ||
      message === null ||
      !("type" in message) ||
      message.type !== "gnd-mutate-store" ||
      !("operations" in message) ||
      !Array.isArray(message.operations)
    ) {
      return;
    }

    // This protocol is internal to this extension (not a window.postMessage bridge).
    const request = message as StoreMutationRequest;
    void mutateStore((latest) => applyStoreOperations(latest, request.operations)).then(
      (result) => sendResponse({ ok: true, result }),
      (error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : "Could not update notebook storage",
        }),
    );
    // Keep the response channel open until the queued read-modify-write completes.
    return true;
  },
);

async function toggleInActiveTab(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "toggle-panel" });
  } catch {
    // Active tab is not gemini.google.com or content script not ready yet.
  }
}

chrome.action.onClicked.addListener(() => {
  void toggleInActiveTab();
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-panel") {
    void toggleInActiveTab();
  }
});
