import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import {
  cleanPageTitle,
  extractNotebookHomeSnapshot,
  extractSidebarNotebooks,
  snapshotBelongsToNotebook,
} from "../src/dom-extract.ts";
import {
  createEmptyStore,
  createStoreMutator,
  mergeNotebookChatsInStore,
  upsertNotebookInStore,
} from "../src/storage.ts";
import type { DockStoreData } from "../src/types.ts";

const NOTEBOOK_A_ID = "c9d65c5e-0e9b-4561-a86d-0688f036626d";
const NOTEBOOK_B_ID = "11111111-2222-3333-4444-555555555555";

const REALISTIC_NOTEBOOK_HTML = `<!doctype html>
<html>
  <head><title>Gemini Notebook</title></head>
  <body>
    <main>
      <h1 class="cdk-visually-hidden ng-star-inserted">Conversation with Gemini</h1>
      <bard-sidenav>
        <a href="/notebook/${NOTEBOOK_A_ID}" class="mat-mdc-list-item">
          <span class="mdc-list-item__content">
            <span class="mat-mdc-list-item-unscoped-content">
              <span class="label-and-badge">
                <span class="title-text gds-emphasized-body-s">日常生活</span>
              </span>
            </span>
          </span>
        </a>
        <a href="/notebook/${NOTEBOOK_B_ID}" class="mat-mdc-list-item">
          <span class="mdc-list-item__content">
            <span class="mat-mdc-list-item-unscoped-content">
              <span class="label-and-badge">
                <span class="title-text gds-emphasized-body-s">Think Out Loud</span>
              </span>
            </span>
          </span>
        </a>
        <a href="/app/aaaaaaaaaaaaaaaa" class="mat-mdc-list-item gem-nav-list-item mdc-list-item--with-leading-icon">
          <span>普通侧边栏对话不应该混进来</span>
        </a>
      </bard-sidenav>

      <notebook-title-container-content class="ng-star-inserted">
        <div class="notebook-title-container-content">
          <div class="title-row">
            <h1 class="gds-display-s">日常生活</h1>
          </div>
        </div>
      </notebook-title-container-content>

      <rich-textarea></rich-textarea>

      <div class="past-chats">
        <a class="project-chat-row-content" href="/app/787a263a477d2357">
          <div class="chat-header">
            <div class="chat-title-container">
              <h2 class="chat-title gds-title-m">编程助手拉扯</h2>
            </div>
            <span class="chat-date">Yesterday</span>
          </div>
        </a>
        <a class="project-chat-row-content" href="/app/bbbbbbbbbbbbbbbb">
          <div class="chat-header">
            <div class="chat-title-container">
              <h2 class="chat-title gds-title-m">父母沪周边养老考察</h2>
            </div>
            <span class="chat-date">Dec 7</span>
          </div>
        </a>
        <a class="project-chat-row-content" href="/app/cccccccccccccccc">
          <div class="chat-header">
            <div class="chat-title-container">
              <h2 class="chat-title gds-title-m">Google Gemini</h2>
            </div>
            <span class="chat-date">Dec 5</span>
          </div>
        </a>
      </div>
    </main>
  </body>
</html>`;

test("extractNotebookHomeSnapshot reads exact title, readiness, and clean Past chats", () => {
  const { document } = parseHTML(REALISTIC_NOTEBOOK_HTML);
  const snap = extractNotebookHomeSnapshot(document as unknown as Document, NOTEBOOK_A_ID);

  assert.equal(snap.headerReady, true);
  assert.equal(snap.composerReady, true);
  assert.equal(snap.expectedTitle, "日常生活");
  assert.equal(snap.title, "日常生活");
  assert.equal(snapshotBelongsToNotebook(snap), true);
  assert.deepEqual(snap.chats, [
    { id: "787a263a477d2357", title: "编程助手拉扯" },
    { id: "bbbbbbbbbbbbbbbb", title: "父母沪周边养老考察" },
  ]);
});

test("snapshotBelongsToNotebook rejects stale DOM from previous Notebook during SPA transition", () => {
  const { document } = parseHTML(REALISTIC_NOTEBOOK_HTML);
  // Route already switched to Notebook B, but DOM still renders Notebook A ("日常生活").
  const staleSnap = extractNotebookHomeSnapshot(document as unknown as Document, NOTEBOOK_B_ID);

  assert.equal(staleSnap.expectedTitle, "Think Out Loud");
  assert.equal(staleSnap.title, "日常生活");
  assert.equal(
    snapshotBelongsToNotebook(staleSnap, { id: NOTEBOOK_A_ID, title: "日常生活" }),
    false,
  );
});

test("extractSidebarNotebooks discovers all mounted notebooks dynamically", () => {
  const { document } = parseHTML(REALISTIC_NOTEBOOK_HTML);
  const notebooks = extractSidebarNotebooks(document as unknown as Document);

  assert.deepEqual(notebooks, [
    { id: NOTEBOOK_A_ID, title: "日常生活" },
    { id: NOTEBOOK_B_ID, title: "Think Out Loud" },
  ]);
});

test("mergeNotebookChatsInStore prunes deleted chats and clears cache when last chat is deleted", () => {
  const store = createEmptyStore();
  upsertNotebookInStore(store, { id: NOTEBOOK_A_ID, title: "日常生活" });

  mergeNotebookChatsInStore(
    store,
    NOTEBOOK_A_ID,
    [
      { id: "1111111111111111", title: "旧对话 A" },
      { id: "2222222222222222", title: "将被删除的对话" },
    ],
    true,
  );
  assert.equal(store.notebooks[NOTEBOOK_A_ID]?.chats.length, 2);

  // Authoritative empty snapshot clears the last remaining chats
  const cleared = mergeNotebookChatsInStore(store, NOTEBOOK_A_ID, [], true);
  assert.equal(cleared, true);
  assert.deepEqual(store.notebooks[NOTEBOOK_A_ID]?.chats, []);

  // Re-applying empty snapshot reports no change
  assert.equal(mergeNotebookChatsInStore(store, NOTEBOOK_A_ID, [], true), false);
});

test("one shared store mutator serializes concurrent updates without clobbering", async () => {
  let persisted: DockStoreData = createEmptyStore();
  const backend = {
    load: async (): Promise<DockStoreData> => structuredClone(persisted),
    save: async (next: DockStoreData): Promise<void> => {
      persisted = structuredClone(next);
    },
  };

  const backgroundWriter = createStoreMutator(backend);

  await Promise.all([
    backgroundWriter((s) => upsertNotebookInStore(s, { id: NOTEBOOK_A_ID, title: "日常生活" })),
    backgroundWriter((s) =>
      upsertNotebookInStore(s, { id: NOTEBOOK_B_ID, title: "Think Out Loud" }),
    ),
    backgroundWriter((s) =>
      mergeNotebookChatsInStore(
        s,
        NOTEBOOK_A_ID,
        [{ id: "aaaa1111aaaa1111", title: "Chat A" }],
        true,
      ),
    ),
  ]);

  assert.equal(persisted.notebooks[NOTEBOOK_A_ID]?.title, "日常生活");
  assert.equal(persisted.notebooks[NOTEBOOK_B_ID]?.title, "Think Out Loud");
  assert.equal(persisted.notebooks[NOTEBOOK_A_ID]?.chats.length, 1);
});

test("cleanPageTitle filters generic Gemini placeholder titles", () => {
  assert.equal(cleanPageTitle("Google Gemini"), undefined);
  assert.equal(cleanPageTitle("Gemini Notebook"), undefined);
  assert.equal(cleanPageTitle("Conversation with Gemini"), undefined);
  assert.equal(cleanPageTitle("编程助手拉扯 - Google Gemini"), "编程助手拉扯");
});
