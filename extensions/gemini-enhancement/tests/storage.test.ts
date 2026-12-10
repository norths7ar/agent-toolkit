import assert from "node:assert/strict";
import test from "node:test";
import {
  createEmptyStore,
  createStoreMutator,
  isStoreAtLeastAsRecent,
  upsertNotebookInStore,
} from "../src/storage.ts";
import type { DockStoreData } from "../src/types.ts";

test("the shared writer advances persisted revision only for successful changes", async () => {
  // Existing v4 data predates revisions and must not require a cache reset.
  let persisted: DockStoreData = { version: 1, pinned: false, debug: false, notebooks: {} };
  let failNextSave = false;
  const write = createStoreMutator({
    load: async () => structuredClone(persisted),
    save: async (next) => {
      if (failNextSave) {
        failNextSave = false;
        throw new Error("simulated write failure");
      }
      persisted = structuredClone(next);
    },
  });

  const [first, second] = await Promise.all([
    write((store) => upsertNotebookInStore(store, { id: "a", title: "A" })),
    write((store) => upsertNotebookInStore(store, { id: "b", title: "B" })),
  ]);
  assert.equal(first.store.revision, 1);
  assert.equal(second.store.revision, 2);
  assert.equal(persisted.revision, 2);

  const unchanged = await write(() => false);
  assert.equal(unchanged.store.revision, 2);
  failNextSave = true;
  await assert.rejects(
    write((store) => upsertNotebookInStore(store, { id: "c", title: "C" })),
    /simulated write failure/,
  );
  assert.equal(persisted.revision, 2);
  const recovered = await write((store) => upsertNotebookInStore(store, { id: "d", title: "D" }));
  assert.equal(recovered.store.revision, 3);
  assert.equal(recovered.store.notebooks.c, undefined);
});

test("late mutation replies and storage events cannot replace a newer snapshot", () => {
  let current = createEmptyStore();
  const first = { ...createEmptyStore(), revision: 1, pinned: true };
  const second = { ...first, revision: 2, debug: true };

  const accept = (next: DockStoreData): void => {
    if (isStoreAtLeastAsRecent(next, current)) {
      current = next;
    }
  };

  accept(second); // A newer storage event arrives before an older mutation reply.
  accept(first);
  assert.equal(current, second);
  accept({ version: 1, pinned: false, debug: false, notebooks: {} });
  assert.equal(current, second);
  accept({ ...second }); // The matching reply and event may deliver the same revision twice.
  assert.deepEqual(current, second);
  assert.equal(isStoreAtLeastAsRecent(first, createEmptyStore()), true);
});
