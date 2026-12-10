import assert from "node:assert/strict";
import test from "node:test";
import {
  NotebookPageCollector,
  parseNotebookRequest,
  parseNotebookResponse,
  type NotebookRequest,
} from "../src/notebook-rpc.ts";

const NOTEBOOK_ID = "c9d65c5e-0e9b-4561-a86d-0688f036626d";
const OTHER_NOTEBOOK_ID = "11111111-2222-3333-4444-555555555555";
const first: NotebookRequest = { notebookId: NOTEBOOK_ID, cursor: null };

function requestBody(
  cursor: string | null = null,
  resource: string | null = `notebooks/${NOTEBOOK_ID}`,
): string {
  return new URLSearchParams({
    "f.req": JSON.stringify([
      [
        [
          "MaZiqc",
          JSON.stringify([cursor ? 100 : 10, cursor, [null, null, 1, resource, 1]]),
          null,
          "generic",
        ],
      ],
    ]),
  }).toString();
}

function row(index: number, notebookId = NOTEBOOK_ID): unknown[] {
  return [
    `c_${index.toString(16).padStart(16, "0")}`,
    `Chat ${index}`,
    null,
    null,
    null,
    [1_800_000_000 - index, 123_000_000],
    null,
    `notebooks/${notebookId}`,
  ];
}

function responseText(payload: unknown): string {
  const chunk = JSON.stringify([
    ["wrb.fr", "MaZiqc", JSON.stringify(payload), null, null, null, "generic"],
  ]);
  return `)]}'\n\n${chunk.length}\n${chunk}\n`;
}

test("notebook requests use the scoped field and reject global or ambiguous batches", () => {
  assert.deepEqual(parseNotebookRequest(requestBody()), first);
  assert.deepEqual(parseNotebookRequest(requestBody("cursor+with/slashes==")), {
    ...first,
    cursor: "cursor+with/slashes==",
  });
  assert.equal(parseNotebookRequest(requestBody(null, null)), null);
  assert.equal(parseNotebookRequest(requestBody(null, `unrelated/${NOTEBOOK_ID}`)), null);
  assert.equal(parseNotebookRequest(`uuid=${NOTEBOOK_ID}`), null);

  const params = new URLSearchParams(requestBody());
  const call = [
    "MaZiqc",
    JSON.stringify([10, null, [null, null, 1, `notebooks/${NOTEBOOK_ID}`, 1]]),
    null,
    "generic",
  ];
  params.set("f.req", JSON.stringify([[call, call]]));
  assert.equal(parseNotebookRequest(params.toString()), null);
});

test("response parser validates owners, timestamps, cursors, and malformed/error frames", () => {
  const parsed = parseNotebookResponse(responseText([null, null, [row(1)]]), first);
  assert.deepEqual(parsed, {
    ...first,
    nextCursor: null,
    chats: [{ id: "0000000000000001", title: "Chat 1", updatedAt: 1_799_999_999_123 }],
  });
  assert.equal(
    parseNotebookResponse(responseText([null, null, [row(1, OTHER_NOTEBOOK_ID)]]), first),
    null,
  );
  assert.equal(parseNotebookResponse(responseText([null]), first), null);
  assert.equal(parseNotebookResponse(responseText([null, 12, []]), first), null);
  assert.equal(parseNotebookResponse(responseText([null, null, { error: true }]), first), null);
  assert.equal(parseNotebookResponse('[["er","MaZiqc",500]]', first), null);
  assert.equal(parseNotebookResponse('[["wrb.fr","MaZiqc",null]]', first), null);
  assert.equal(parseNotebookResponse("not json", first), null);
  assert.equal(
    parseNotebookResponse(responseText([null, null, [["c_00000001", "title"]]]), first),
    null,
  );
});

test("explicit empty payloads produce a complete empty snapshot, not malformed data", () => {
  for (const payload of [
    [null, null],
    [null, null, null],
    [null, null, []],
  ]) {
    const collector = new NotebookPageCollector();
    const context = collector.begin(first, 100);
    const response = parseNotebookResponse(responseText(payload), first);
    assert.ok(context);
    assert.ok(response);
    assert.deepEqual(collector.accept(context, response), {
      notebookId: NOTEBOOK_ID,
      chats: [],
      startedAt: 100,
    });
  }
});

test("ten first-page chats plus eleven continuation chats publish only the complete chain", () => {
  const collector = new NotebookPageCollector();
  const firstContext = collector.begin(first, 100);
  const firstPage = parseNotebookResponse(
    responseText([null, "next", Array.from({ length: 10 }, (_, i) => row(i))]),
    first,
  );
  assert.ok(firstContext);
  assert.ok(firstPage);
  assert.equal(collector.accept(firstContext, firstPage), null);

  const next = { ...first, cursor: "next" };
  const nextContext = collector.begin(next, 200);
  const nextPage = parseNotebookResponse(
    responseText([null, null, Array.from({ length: 11 }, (_, i) => row(i + 10))]),
    next,
  );
  assert.ok(nextContext);
  assert.ok(nextPage);
  const complete = collector.accept(nextContext, nextPage);
  assert.ok(complete);
  assert.equal(complete.startedAt, 100);
  assert.equal(complete.chats.length, 21);
  assert.equal(complete.chats[0]?.title, "Chat 0");
  assert.equal(complete.chats[20]?.title, "Chat 20");
  assert.equal(collector.accept(nextContext, nextPage), null);
});

test("out-of-order page parsing is buffered until the first page links its cursor", () => {
  const collector = new NotebookPageCollector();
  const firstContext = collector.begin(first, 100);
  const next = { ...first, cursor: "next" };
  const nextContext = collector.begin(next, 110);
  const nextPage = parseNotebookResponse(responseText([null, null, [row(2)]]), next);
  const firstPage = parseNotebookResponse(responseText([null, "next", [row(1)]]), first);
  assert.ok(firstContext);
  assert.ok(nextContext);
  assert.ok(nextPage);
  assert.ok(firstPage);
  assert.equal(collector.accept(nextContext, nextPage), null);
  assert.deepEqual(
    collector.accept(firstContext, firstPage)?.chats.map((chat) => chat.title),
    ["Chat 1", "Chat 2"],
  );
});

test("new first pages invalidate stale first-page and continuation responses", () => {
  const collector = new NotebookPageCollector();
  const oldFirst = collector.begin(first, 100);
  const next = { ...first, cursor: "next" };
  const oldNext = collector.begin(next, 110);
  const latest = collector.begin(first, 200);
  assert.equal(collector.begin(first, 150), null);
  assert.equal(collector.begin(next, 150), null);
  const oldFirstPage = parseNotebookResponse(responseText([null, "next", [row(1)]]), first);
  const oldNextPage = parseNotebookResponse(responseText([null, null, [row(2)]]), next);
  const latestPage = parseNotebookResponse(responseText([null, null, [row(3)]]), first);
  assert.ok(oldFirst);
  assert.ok(oldNext);
  assert.ok(latest);
  assert.ok(oldFirstPage);
  assert.ok(oldNextPage);
  assert.ok(latestPage);
  assert.equal(collector.accept(oldFirst, oldFirstPage), null);
  assert.equal(collector.accept(oldNext, oldNextPage), null);
  assert.equal(collector.accept(latest, latestPage)?.chats[0]?.title, "Chat 3");
});

test("isolated, mismatched, unlinked, or looping continuation pages never complete", () => {
  const collector = new NotebookPageCollector();
  const next = { ...first, cursor: "next" };
  assert.equal(collector.begin(next, 100), null);
  const context = collector.begin(first, 200);
  const nextContext = collector.begin(next, 210);
  const terminal = parseNotebookResponse(responseText([null, null, [row(2)]]), next);
  assert.ok(context);
  assert.ok(nextContext);
  assert.ok(terminal);
  assert.equal(collector.accept(context, terminal), null);
  assert.equal(collector.accept(nextContext, { ...terminal, notebookId: OTHER_NOTEBOOK_ID }), null);
  assert.equal(collector.accept(nextContext, terminal), null);
  const firstPage = parseNotebookResponse(responseText([null, "other-cursor", [row(1)]]), first);
  assert.ok(firstPage);
  assert.equal(collector.accept(context, firstPage), null);

  const loopRequest = { ...first, cursor: "other-cursor" };
  const loopContext = collector.begin(loopRequest, 220);
  const loopPage = parseNotebookResponse(responseText([null, "other-cursor", []]), loopRequest);
  assert.ok(loopContext);
  assert.ok(loopPage);
  assert.equal(collector.accept(loopContext, loopPage), null);
});
