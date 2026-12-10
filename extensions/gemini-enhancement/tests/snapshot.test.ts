import assert from "node:assert/strict";
import test from "node:test";
import {
  NotebookPageCollector,
  type CompletedNotebookSnapshot,
  type NotebookResponse,
} from "../src/notebook-rpc.ts";
import { createEmptyStore, createStoreMutator } from "../src/storage.ts";
import { applyStoreOperations } from "../src/store-operations.ts";
import type { ExtractedChat } from "../src/types.ts";

test("only a complete collected RPC snapshot can remove cached chats", () => {
  const store = createEmptyStore();
  const notebookId = "notebook";
  const collector = new NotebookPageCollector();
  const commit = (snapshot: CompletedNotebookSnapshot | null) => {
    if (!snapshot) return false;
    return applyStoreOperations(store, [
      {
        type: "notebook-snapshot",
        notebook: { id: snapshot.notebookId },
        chats: snapshot.chats,
        replaceExisting: true,
        startedAt: snapshot.startedAt,
      },
    ]);
  };
  const accept = (page: NotebookResponse, startedAt: number) => {
    const context = collector.begin({ notebookId, cursor: page.cursor }, startedAt);
    assert.ok(context);
    return commit(collector.accept(context, page));
  };
  const chatIds = () => store.notebooks[notebookId]?.chats.map((chat) => chat.id);
  const kept = { id: "kept", title: "Kept" };
  const next = { id: "next", title: "Next" };

  commit({ notebookId, chats: [kept, { id: "deleted", title: "Deleted" }], startedAt: 10 });
  assert.equal(accept({ notebookId, cursor: null, nextCursor: "more", chats: [kept] }, 20), false);
  assert.deepEqual(chatIds(), ["kept", "deleted"]);

  assert.equal(accept({ notebookId, cursor: "more", nextCursor: null, chats: [next] }, 21), true);
  assert.deepEqual(chatIds(), ["kept", "next"]);

  assert.equal(accept({ notebookId, cursor: null, nextCursor: null, chats: [] }, 30), true);
  assert.deepEqual(chatIds(), []);
});

test("complete snapshots preserve the newest request across writes", async () => {
  let persisted = createEmptyStore();
  const write = createStoreMutator({
    load: async () => structuredClone(persisted),
    save: async (next) => {
      persisted = structuredClone(next);
    },
  });
  const submit = (startedAt: number, chats: ExtractedChat[], title = "Notebook title") =>
    write((store) =>
      applyStoreOperations(store, [
        {
          type: "notebook-snapshot",
          notebook: { id: "NOTEBOOK", title },
          chats,
          replaceExisting: true,
          startedAt,
        },
      ]),
    );
  const chats = [{ id: "chat", title: "Chat" }];

  await submit(10, chats);
  assert.equal((await submit(20, chats)).changed, true);
  assert.equal(persisted.notebooks.notebook?.snapshotStartedAt, 20);
  assert.equal(persisted.revision, 2);

  assert.equal((await submit(20, chats)).changed, false);
  assert.equal(persisted.revision, 2);

  assert.equal((await submit(30, [])).changed, true);
  assert.deepEqual(persisted.notebooks.notebook?.chats, []);
  assert.equal((await submit(25, chats, "Stale title")).changed, false);
  assert.equal(persisted.notebooks.notebook?.snapshotStartedAt, 30);
  assert.equal(persisted.notebooks.notebook?.title, "Notebook title");
  assert.deepEqual(persisted.notebooks.notebook?.chats, []);
  assert.equal(persisted.revision, 3);
});

test("late chat title updates cannot restore chats removed by a complete snapshot", () => {
  const store = createEmptyStore();
  const updateTitle = (attributedAt?: number) =>
    applyStoreOperations(store, [
      {
        type: "upsert-chat",
        notebookId: "notebook",
        chat: { id: "chat", title: "New title" },
        ...(attributedAt === undefined ? {} : { attributedAt }),
      },
    ]);
  const applySnapshot = (startedAt: number, chats: ExtractedChat[]) =>
    applyStoreOperations(store, [
      {
        type: "notebook-snapshot",
        notebook: { id: "notebook" },
        chats,
        replaceExisting: true,
        startedAt,
      },
    ]);

  assert.equal(updateTitle(), false);
  assert.deepEqual(store.notebooks, {});
  applySnapshot(10, [{ id: "chat", title: "Original title" }]);
  assert.equal(updateTitle(), true);
  assert.equal(store.notebooks.notebook?.chats[0]?.title, "New title");

  applySnapshot(20, []);
  assert.equal(updateTitle(), false);
  assert.equal(updateTitle(19), false);
  assert.equal(updateTitle(20), false);
  assert.deepEqual(store.notebooks.notebook?.chats, []);
  assert.equal(updateTitle(21), true);
});
