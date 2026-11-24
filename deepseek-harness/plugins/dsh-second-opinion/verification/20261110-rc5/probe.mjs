import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Context } from "@deepseek-ai/cordis";
import { AgentRegistry, installModelSelection, assembleContextFor } from "@deepseek-ai/dsh-agent";
import { SessionStore } from "@deepseek-ai/dsh-session";
import { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import { SystemPrompt, renderPrompt } from "@deepseek-ai/dsh-system-prompt";
import { AgentLoop } from "@deepseek-ai/dsh-agent-loop";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import fs from "node:fs";
const outputRoot = fileURLToPath(
  new URL("../../../../../.tmp/20261124-second-opinion-history/context/", import.meta.url),
);
fs.mkdirSync(outputRoot, { recursive: true });
const ctx = new Context();
new AgentRegistry(ctx);
new SessionStore(ctx);
new SessionProjectionRegistry(ctx);
new SystemPrompt(ctx, { personaPrefix: "DEFAULT" });
let persistenceCalls = 0;
ctx.provide("sessionPersistence", {
  create: () => {
    persistenceCalls++;
    throw Error("Unexpected persistence");
  },
});
let request;
ctx.provide("llm", {
  prepareCall: async (config) => ({
    config,
    stream: async function* (r) {
      request = r;
      yield { type: "text-delta", index: 0, text: "Offline opinion" };
      yield { type: "finish", reason: { kind: "stop" } };
    },
  }),
});
ctx.provide("tools", {});
const loop = new AgentLoop(ctx, { agents: [], maxParallelToolCalls: { get: () => 10 } });
let published = 0;
ctx.on("session/created", () => published++);
ctx.on("agent/created", () => published++);
// Execute the exact model-guidance apply body with its schema import omitted.
const source = fs.readFileSync(
  new URL("../../../dsh-model-guidance/index.js", import.meta.url),
  "utf8",
);
const body = source
  .slice(source.indexOf("export function apply"))
  .replace("export function apply", "function apply");
new Function("ctx", "config", body + "\napply(ctx,config);")(ctx, {
  data: {
    get: () => ({ guides: { g: { text: "B GUIDANCE" } }, bindings: { offline: { B: "g" } } }),
  },
});
const session = ctx.sessions.prepare("offline-draft");
const p = loop.prepare(ctx, session.id, { provider: "offline", model: "B" }, session);
installModelSelection(p.agent.ctx, { current: { provider: "offline", model: "B" } });
const assembly = await ctx.systemPrompt.assemble(assembleContextFor(p.agent));
console.log("assembly", renderPrompt(assembly));
p.agent.followup(
  createUserMessage({ content: [{ type: "text", text: "Question" }], source: { kind: "user" } }),
);
await p.agent.whenIdle();
assert.equal(published, 0);
assert.equal(ctx.sessions.get(session.id), undefined);
assert.equal(ctx.agents.get(session.id), undefined);
assert.equal(persistenceCalls, 0);
assert.equal(request.model, "B");
assert.match(request.messages[0].content[0].text, /B GUIDANCE/);
assert.equal(session.deriveMessages().at(-1).content[0].text, "Offline opinion");
assert.equal(session.snapshotEvents().at(-1).data.reason.kind, "completed");
const result = {
  passed: 8,
  published,
  registered: false,
  agentRegistered: false,
  persistenceCalls,
  model: request.model,
  guidance: "B GUIDANCE",
  status: "completed",
  limits: [
    "Actual Cordis/AgentLoop/Session/SystemPrompt; mocked llm/tools/persistence",
    "Exact model-guidance apply body executed; schema import omitted",
    "No deployed preset mount, real adapters, global deployment plugins or desktop tested",
    "prepare is rc.5 internal API, not public lifecycle contract",
  ],
};
fs.writeFileSync(outputRoot + "result.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await p.dispose();
