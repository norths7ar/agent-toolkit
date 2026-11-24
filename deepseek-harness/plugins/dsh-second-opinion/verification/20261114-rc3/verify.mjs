import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Context, Service } from "@deepseek-ai/cordis";
import { AgentRegistry, installModelSelection } from "@deepseek-ai/dsh-agent";
import { SessionStore } from "@deepseek-ai/dsh-session";
import { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import { ToolRuntime } from "@deepseek-ai/dsh-tools";
import { AgentLoop } from "@deepseek-ai/dsh-agent-loop";
import { SessionQueryEngine } from "@deepseek-ai/dsh-session-query";
import { createUserMessage, createAssistantMessage } from "@deepseek-ai/dsh-llm";
import { apply as checkpointPolicy } from "@deepseek-ai/dsh-session-checkpoint-policy";
import { createAdapter } from "../../adapter.js";
import { startBackend } from "../../backend.js";
import { apply as nativeExecutor } from "@deepseek-ai/dsh-tool-executor-native";
const outputRoot = fileURLToPath(
  new URL("../../../../../.tmp/20261124-second-opinion-history/rc3/", import.meta.url),
);
fs.mkdirSync(outputRoot, { recursive: true });
const ctx = new Context();
new AgentRegistry(ctx);
new SessionStore(ctx);
new SessionProjectionRegistry(ctx);
new SystemPrompt(ctx, { personaPrefix: "DEFAULT" });
new ToolRuntime(ctx);
const requests = [];
ctx.provide("llm", {
  resolveCallConfig: async (c) => c,
  resolveModelInfo: async () => ({ inputModalities: ["text"] }),
  prepareCall: async (config) => ({
    config,
    stream: async function* (request) {
      requests.push(request);
      yield { type: "text-delta", index: 0, text: "Offline opinion" };
      yield { type: "finish", reason: { kind: "stop" } };
    },
  }),
});
new AgentLoop(ctx, { agents: [], maxParallelToolCalls: { get: () => 10 } });
await ctx.agents[Service.init]();
await ctx.agentLoop[Service.init]();
const sourceHandle = await ctx.agents.create({
  sessionId: "source",
  agentOptions: { provider: "offline", model: "A" },
  setup: async (c) => {
    installModelSelection(c);
    nativeExecutor(c);
  },
});
const source = sourceHandle.agent.session;
source.append("turn/start", { turn: 1 });
source.append("step/start", { turn: 1, step: 1 });
source.append(
  "user/message",
  createUserMessage({ content: [{ type: "text", text: "Question" }], source: { kind: "user" } }),
  { surfaceOp: "append" },
);
const reply = createAssistantMessage({
  content: [{ type: "text", text: "A answer" }],
  source: { provider: "offline", model: "A" },
});
source.append(
  "assistant/message",
  { turn: 1, step: 1, message: reply, stream: [] },
  { surfaceOp: "append" },
);
source.append("step/end", { turn: 1, step: 1 });
source.append("turn/end", { turn: 1, reason: { kind: "completed" } });
const before = JSON.stringify(source.snapshotEvents());
const attached = [];
ctx.provide("sessionController", {
  agents: {
    presetForSession: () => undefined,
    composeAgent: async () => ({
      setup: async (c) => {
        installModelSelection(c);
        nativeExecutor(c);
      },
    }),
  },
  commands: { forkWorkspace: async () => ({ attachSession: async (id) => attached.push(id) }) },
});
new SessionQueryEngine(ctx);
checkpointPolicy(ctx);
const routes = new Map();
ctx.provide("connection", {
  fetch: {
    register(r) {
      routes.set(r.path, r.fetch);
      return () => routes.delete(r.path);
    },
  },
});
const guide = fs.readFileSync(
  new URL("../../../dsh-model-guidance/index.js", import.meta.url),
  "utf8",
);
new Function(
  "ctx",
  "config",
  guide
    .slice(guide.indexOf("export function apply"))
    .replace("export function apply", "function apply") + "\napply(ctx,config);",
)(ctx, {
  data: {
    get: () => ({ guides: { b: { text: "B GUIDANCE" } }, bindings: { offline: { B: "b" } } }),
  },
});
process.env.DSH_HOME = fs.mkdtempSync(outputRoot + "20261114-data-");
await startBackend(ctx, { defaultPrompt: { get: () => "Give an opinion" } }, createAdapter(ctx));
async function api(name, data) {
  const response = await routes.get("/api/local-second-opinion/" + name)(
    new Request("http://localhost/api/local-second-opinion/" + name, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  );
  const value = await response.json();
  assert.equal(response.status, 200, JSON.stringify(value));
  return value;
}
const candidate = await api("invite", {
  sessionId: "source",
  anchorMessageId: reply.id,
  requestId: crypto.randomUUID(),
  provider: "offline",
  model: "B",
});
let item;
for (let i = 0; i < 100; i++) {
  const r = await routes.get("/api/local-second-opinion/state")(
    new Request("http://localhost/api/local-second-opinion/state?sessionId=source"),
  );
  item = (await r.json()).candidates[0];
  if (item.canContinue || item.status === "error") break;
  await new Promise((r) => setTimeout(r, 10));
}
assert.equal(item.status, "completed", JSON.stringify(item));
assert.equal(item.text, "Offline opinion");
assert.equal(ctx.agents.list().length, 1);
assert.equal(JSON.stringify(source.snapshotEvents()), before);
assert.equal(requests.length, 1);
assert.equal((requests[0].tools ?? []).length, 0);
assert.equal(requests[0].model, "B");
assert.match(JSON.stringify(requests[0].messages), /B GUIDANCE/);
const branch = await api("continue", { sessionId: "source", id: candidate.id });
assert.equal(ctx.agents.list().length, 2);
assert.equal(
  ctx.sessions.get(branch.sessionId).deriveMessages().at(-1).content[0].text,
  "Offline opinion",
);
assert.deepEqual(await api("continue", { sessionId: "source", id: candidate.id }), branch);
assert.equal(requests.length, 1);
assert.equal(attached.at(-1), branch.sessionId);
console.log(
  "PASS: real rc.3 AgentLoop/Session/Query/Tools/checkpoint; mock LLM/preset; no preview publication, source unchanged, B guidance, saved reply promotion, repeat reuse.",
);
await ctx.fiber.dispose();
