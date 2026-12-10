import {
  mergeNotebookChatsInStore,
  upsertNotebookInStore,
  upsertSingleChatInStore,
} from "./storage.ts";
import type { DockStoreData, ExtractedChat } from "./types.ts";

interface NotebookInput {
  id: string;
  title?: string;
  emoji?: string;
  visitedAt?: number;
}

export type StoreOperation =
  | { type: "toggle-setting"; setting: "pinned" | "debug" }
  | { type: "upsert-notebooks"; notebooks: NotebookInput[] }
  | {
      type: "notebook-snapshot";
      notebook: NotebookInput;
      chats: ExtractedChat[];
      replaceExisting: boolean;
      startedAt?: number;
    }
  | {
      type: "upsert-chat";
      notebookId: string;
      chat: { id: string; title?: string; updatedAt?: number };
      attributedAt?: number;
    };

export interface StoreMutationRequest {
  type: "gnd-mutate-store";
  operations: StoreOperation[];
}

export interface StoreMutationResult {
  store: DockStoreData;
  changed: boolean;
}

export type StoreMutationResponse =
  { ok: true; result: StoreMutationResult } | { ok: false; error: string };

export function applyStoreOperations(store: DockStoreData, operations: StoreOperation[]): boolean {
  let changed = false;
  for (const operation of operations) {
    switch (operation.type) {
      case "toggle-setting":
        store[operation.setting] = !store[operation.setting];
        changed = true;
        break;
      case "upsert-notebooks":
        for (const notebook of operation.notebooks) {
          changed = upsertNotebookInStore(store, notebook) || changed;
        }
        break;
      case "notebook-snapshot": {
        const id = operation.notebook.id.toLowerCase();
        const startedAt = operation.replaceExisting ? operation.startedAt : undefined;
        const previousStartedAt = store.notebooks[id]?.snapshotStartedAt;
        if (
          startedAt !== undefined &&
          previousStartedAt !== undefined &&
          startedAt <= previousStartedAt
        ) {
          break;
        }

        changed = upsertNotebookInStore(store, operation.notebook) || changed;
        changed =
          mergeNotebookChatsInStore(store, id, operation.chats, operation.replaceExisting) ||
          changed;
        if (startedAt !== undefined) {
          store.notebooks[id]!.snapshotStartedAt = startedAt;
          changed = true;
        }
        break;
      }
      case "upsert-chat":
        changed =
          upsertSingleChatInStore(
            store,
            operation.notebookId,
            operation.chat,
            operation.attributedAt,
          ) || changed;
        break;
    }
  }
  return changed;
}
