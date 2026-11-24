import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Session, buildForkSeed, interruptedTurnClosers } from "@deepseek-ai/dsh-session";
import {
  createUserMessage,
  createAssistantMessage,
  AssistantStreamAccumulator,
  assembleAssistantStream,
} from "@deepseek-ai/dsh-llm";
const root = fileURLToPath(
  new URL("../../../../../.tmp/20261124-second-opinion-history/promotion/", import.meta.url),
);
fs.mkdirSync(root, { recursive: true });
const checks = [];
function check(name, fn) {
  fn();
  checks.push(name);
}
function reply(text, model = "A") {
  const acc = new AssistantStreamAccumulator();
  acc.push({ time: 1, chunk: { type: "text-delta", index: 0, text } });
  acc.push({ time: 2, chunk: { type: "finish", reason: { kind: "stop" } } });
  const stream = acc.snapshot();
  const message = createAssistantMessage({
    content: assembleAssistantStream(stream).blocks(),
    source: { provider: "offline", model },
  });
  return { message, stream };
}
function appendTurn(s, turn, question, result) {
  s.append("turn/start", { turn });
  s.append("step/start", { turn, step: turn });
  s.append("user/message", question, { surfaceOp: "append" });
  s.append("assistant/message", { turn, step: turn, ...result }, { surfaceOp: "append" });
  s.append("step/end", { turn, step: turn });
  s.append("turn/end", { turn, reason: { kind: "completed" } });
}
const user = (text) =>
  createUserMessage({ content: [{ type: "text", text }], source: { kind: "user" } });
const source = Session.create("source");
appendTurn(source, 1, user("Original question"), reply("Original answer"));
const boundary = source.seq - 1;
const seed = buildForkSeed(source.snapshotEvents(), boundary);
appendTurn(source, 2, user("Later question must not leak"), reply("Later answer must not leak"));
const opinion = {
  id: "opinion-one",
  question: user("What do you think of this analysis?"),
  ...reply("**Existing opinion** from B", "B"),
};
const branch = Session.create(
  "branch-one",
  seed,
  { ...source.header, id: "branch-one", parentSession: "source", isSeeded: true },
  boundary + 1,
);
appendTurn(branch, 2, opinion.question, { message: opinion.message, stream: opinion.stream });
check("Fixed prefix excludes later source messages", () =>
  assert.equal(
    branch.deriveMessages().some((m) => JSON.stringify(m).includes("must not leak")),
    false,
  ),
);
check("Original opinion identity/content preserved", () =>
  assert.deepEqual(branch.deriveMessages().at(-1), opinion.message),
);
check("Original consultation preserved", () =>
  assert.deepEqual(branch.deriveMessages().at(-2), opinion.question),
);
check("Completed branch requires no synthetic interruption repair", () =>
  assert.deepEqual(interruptedTurnClosers(branch.snapshotEvents()), []),
);
const saved = {
  header: branch.header,
  events: branch.snapshotEvents(),
  inheritedEventCount: branch.inheritedEventCount,
};
fs.writeFileSync(path.join(root, "synthetic-branch.json"), JSON.stringify(saved, null, 2));
const loaded = JSON.parse(fs.readFileSync(path.join(root, "synthetic-branch.json")));
const restored = Session.fromRestore(
  loaded.header.id,
  loaded.events,
  loaded.header,
  loaded.inheritedEventCount,
  "owned",
);
check("Disk JSON round trip retains effective messages", () =>
  assert.deepEqual(restored.deriveMessages(), branch.deriveMessages()),
);
check("Disk round trip retains model B attribution and stream", () => {
  const e = restored
    .snapshotEvents()
    .find((e) => e.type === "assistant/message" && e.data.message.id === opinion.message.id);
  assert.equal(e.data.message.source.model, "B");
  assert.deepEqual(assembleAssistantStream(e.data.stream).blocks(), opinion.message.content);
});
appendTurn(restored, 3, user("Follow-up to B"), reply("Follow-up answer", "B"));
check("Continuation can append without replacing opinion", () =>
  assert.equal(restored.deriveMessages().filter((m) => m.id === opinion.message.id).length, 1),
);
check("Saved preview does not grow with continuation", () =>
  assert.equal(opinion.message.content[0].text, "**Existing opinion** from B"),
);
// This map is a plugin design probe, not host idempotency.
const mapFile = path.join(root, "synthetic-map.json");
fs.writeFileSync(mapFile, JSON.stringify({ [opinion.id]: branch.id }));
let creates = 0;
function promote(id) {
  const map = JSON.parse(fs.readFileSync(mapFile));
  if (map[id]) return map[id];
  creates++;
  return "unexpected";
}
check("Plugin mapping can reuse branch across reload", () => {
  assert.equal(promote(opinion.id), branch.id);
  assert.equal(promote(opinion.id), branch.id);
  assert.equal(creates, 0);
});
console.log(
  JSON.stringify(
    {
      passed: checks.length,
      checks,
      limits: [
        "Detached Session only: not real Agents.create/desktop/persistence codec",
        "Synthetic complete text stream only; no network or model calls",
        "Idempotency check is plugin mapping prototype, not host guarantee",
      ],
    },
    null,
    2,
  ),
);
