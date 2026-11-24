import { fileURLToPath } from "node:url";
import { SessionQueryEngine } from "@deepseek-ai/dsh-session-query";
import assert from "node:assert/strict";
import { Context } from "@deepseek-ai/cordis";
import { AgentRegistry, installModelSelection } from "@deepseek-ai/dsh-agent";
import { SessionStore } from "@deepseek-ai/dsh-session";
import { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import { AgentLoop } from "@deepseek-ai/dsh-agent-loop";
import { ToolRuntime } from "@deepseek-ai/dsh-tools";
import { createUserMessage, createAssistantMessage } from "@deepseek-ai/dsh-llm";
import { createAdapter } from "../../adapter.js";
import { startBackend } from "../../backend.js";
import fs from "node:fs";
const HostCommands = new Function(
  'var SessionCommandController = class {\n\tctx;\n\tagents;\n\tdefaultCwd;\n\t/**\n\t* @param ctx - Host context carrying Agent, model, attachment, title, and Workspace services.\n\t* @param agents - sole owner of create, resume, and Session-local model selection.\n\t* @param defaultCwd - project directory used when create names neither a Workspace nor a cwd.\n\t*/\n\tconstructor(ctx, agents, defaultCwd) {\n\t\tthis.ctx = ctx;\n\t\tthis.agents = agents;\n\t\tthis.defaultCwd = defaultCwd;\n\t}\n\t/**\n\t* Create one ordinary Session for a new conversation, reusing the named\n\t* blank Session while it is an unarchived member of the requested Workspace.\n\t* @param request - optional blank Session to reuse, location, and Agent preset.\n\t* @returns the created or reused Session identity and its preset when configured.\n\t*/\n\tasync create(request) {\n\t\tif (request.workspaceId !== void 0 && request.cwd !== void 0) throw new RemoteError("gateway/bad-request", "session.create accepts workspaceId or cwd, not both", {});\n\t\tlet workspace;\n\t\tif (request.workspaceId !== void 0) {\n\t\t\tworkspace = this.ctx.workspaceRegistry.get(request.workspaceId);\n\t\t\tif (workspace === void 0) throw new RemoteError("workspace/not-found", `workspace "${request.workspaceId}" not found`, { workspaceId: request.workspaceId });\n\t\t}\n\t\tconst cwd = workspace?.path ?? request.cwd ?? this.defaultCwd;\n\t\tlet created;\n\t\ttry {\n\t\t\tcreated = await this.agents.createSession({\n\t\t\t\t...request.sessionId === void 0 ? {} : { sessionId: request.sessionId },\n\t\t\t\tcwd,\n\t\t\t\t...request.agentPreset === void 0 ? {} : { agentPreset: request.agentPreset },\n\t\t\t\treusable: (sessionId) => !this.ctx.workspaceRegistry.archivedSessionIds.includes(sessionId) && (workspace === void 0 || workspace.sessionIds.includes(sessionId))\n\t\t\t});\n\t\t} catch (error) {\n\t\t\tthis.rejectCreation(error);\n\t\t}\n\t\tconst sessionId = created.agent.id;\n\t\tif (workspace !== void 0) try {\n\t\t\tawait workspace.attachSession(sessionId);\n\t\t} catch (error) {\n\t\t\tthrow new RemoteError("session/workspace-attach-failed", `session "${sessionId}" was created but could not attach to workspace "${workspace.id}": ${String(error)}`, {\n\t\t\t\tsessionId,\n\t\t\t\tworkspaceId: workspace.id\n\t\t\t});\n\t\t}\n\t\treturn {\n\t\t\tsessionId,\n\t\t\t...created.agentPreset === void 0 ? {} : { agentPreset: created.agentPreset }\n\t\t};\n\t}\n\t/**\n\t* Validate and install one Session-local model selection; save the default in the background.\n\t* @param request - Session identity and requested model selection.\n\t* @returns the normalized selection installed for the Session, without waiting for default persistence.\n\t*/\n\tasync selectModel(request) {\n\t\tconst agent = await this.resolveAgent(request.sessionId);\n\t\treturn this.agents.serializeImageAdmission(agent, async () => {\n\t\t\ttry {\n\t\t\t\tawait this.requireModel(request);\n\t\t\t\tconst resolved = await this.ctx.llm.resolveCallConfig({\n\t\t\t\t\tprovider: request.provider,\n\t\t\t\t\tmodel: request.model,\n\t\t\t\t\t...request.reasoningEffort === void 0 ? {} : { reasoningEffort: ReasoningEffortId(request.reasoningEffort) }\n\t\t\t\t});\n\t\t\t\tconst selected = {\n\t\t\t\t\tprovider: resolved.provider,\n\t\t\t\t\tmodel: resolved.model,\n\t\t\t\t\t...resolved.reasoningEffort === void 0 ? {} : { reasoningEffort: resolved.reasoningEffort }\n\t\t\t\t};\n\t\t\t\tthis.agents.selectForNextRequest(agent, selected);\n\t\t\t\tthis.ctx.agentDefaultModel.saveSelection(selected).catch((error) => {\n\t\t\t\t\tthis.ctx.logger.warn(`session-controller: model selection changed for the Session but the default was not saved: ${String(error)}`);\n\t\t\t\t});\n\t\t\t\treturn { selected: { ...selected } };\n\t\t\t} catch (error) {\n\t\t\t\tif (remoteErrorOf(error) !== void 0) throw error;\n\t\t\t\tthrow new RemoteError("session/model-unavailable", error instanceof Error ? error.message : String(error), {\n\t\t\t\t\tprovider: request.provider,\n\t\t\t\t\tmodel: request.model\n\t\t\t\t});\n\t\t\t}\n\t\t});\n\t}\n\t/**\n\t* Normalize and append a user-owned Session title.\n\t* @param request - Session identity and proposed title.\n\t* @returns the accepted title and durable event sequence.\n\t*/\n\tasync rename(request) {\n\t\tconst agent = await this.resolveAgent(request.sessionId);\n\t\tconst titles = this.ctx.get("sessionTitle");\n\t\tif (titles === void 0) throw new RemoteError("gateway/internal", "renaming is unavailable: this deployment mounts no session-title service", {});\n\t\ttry {\n\t\t\tconst accepted = titles.rename(agent.session, request.title);\n\t\t\treturn {\n\t\t\t\ttitle: accepted.title,\n\t\t\t\tseq: accepted.eventSeq\n\t\t\t};\n\t\t} catch (error) {\n\t\t\tif (error instanceof SessionTitleInvalidError) throw new RemoteError("session/title-invalid", error.message, { sessionId: request.sessionId });\n\t\t\tthrow new RemoteError("gateway/internal", `failed to rename session "${request.sessionId}": ${String(error)}`, {});\n\t\t}\n\t}\n\t/**\n\t* Create a new ordinary Session from an exact event prefix. An explicit\n\t* `atSeq` is the inclusive cut; an omitted value selects the latest\n\t* completed-turn prefix. An open cut receives synthetic fork closers.\n\t* @param request - source Session and optional exact event boundary.\n\t* @returns the new Session identity.\n\t*/\n\tasync fork(request) {\n\t\tconst env_1 = {\n\t\t\tstack: [],\n\t\t\terror: void 0,\n\t\t\thasError: false\n\t\t};\n\t\ttry {\n\t\t\tlet atSeq;\n\t\t\ttry {\n\t\t\t\tatSeq = request.atSeq === void 0 ? void 0 : SessionSeq(request.atSeq);\n\t\t\t} catch {\n\t\t\t\tthrow new RemoteError("gateway/bad-request", "atSeq must be a non-negative safe integer", {});\n\t\t\t}\n\t\t\tlet observed;\n\t\t\ttry {\n\t\t\t\tobserved = await this.ctx.sessionQuery.observeSession(request.sessionId);\n\t\t\t} catch (error) {\n\t\t\t\tif (error instanceof SessionQueryError && error.code === "SESSION_QUERY_SESSION_NOT_FOUND") throw new RemoteError("session/not-found", `session "${request.sessionId}" not found`, { sessionId: request.sessionId });\n\t\t\t\tthrow new RemoteError("gateway/internal", `fork source unavailable for session "${request.sessionId}": ${String(error)}`, {});\n\t\t\t}\n\t\t\tconst source = __addDisposableResource$3(env_1, observed, false);\n\t\t\tconst boundary = atSeq ?? latestCompletedPrefixBoundary(source.events);\n\t\t\tif (boundary === void 0 || source.events[boundary]?.seq !== boundary) throw new RemoteError("session/fork-unavailable", request.atSeq === void 0 ? `session "${request.sessionId}" has no completed turn to fork from` : `event ${String(request.atSeq)} does not exist in session "${request.sessionId}" (last seq: ${String(source.events.at(-1)?.seq ?? "none")})`, { sessionId: request.sessionId });\n\t\t\tconst seed = buildForkSeed(source.events, boundary);\n\t\t\tlet workspace;\n\t\t\ttry {\n\t\t\t\tworkspace = await this.forkWorkspace(source.header);\n\t\t\t} catch (error) {\n\t\t\t\tthrow new RemoteError("gateway/internal", `failed to resolve fork workspace for session "${request.sessionId}": ${String(error)}`, {});\n\t\t\t}\n\t\t\tconst childId = brandString(`session-${randomUUID()}`);\n\t\t\tconst composition = await this.agents.composeAgent(this.agents.presetForObservation(source));\n\t\t\ttry {\n\t\t\t\tconst { provider, model } = this.ctx.agentDefaultModel.currentSelection();\n\t\t\t\tawait this.ctx.agents.create({\n\t\t\t\t\tsessionId: childId,\n\t\t\t\t\tseed,\n\t\t\t\t\tinheritedEventCount: SessionLogOffset(boundary + 1),\n\t\t\t\t\tmeta: {\n\t\t\t\t\t\t...source.header.cwd === void 0 ? {} : { cwd: source.header.cwd },\n\t\t\t\t\t\tparentSession: source.header.id,\n\t\t\t\t\t\tisSeeded: true,\n\t\t\t\t\t\t...composition.agentPreset === void 0 ? {} : { agentPreset: composition.agentPreset }\n\t\t\t\t\t},\n\t\t\t\t\tagentOptions: {\n\t\t\t\t\t\tprovider,\n\t\t\t\t\t\tmodel\n\t\t\t\t\t},\n\t\t\t\t\tsetup: composition.setup\n\t\t\t\t});\n\t\t\t} catch (error) {\n\t\t\t\tthrow new RemoteError("gateway/internal", `failed to fork session "${request.sessionId}": ${String(error)}`, {});\n\t\t\t}\n\t\t\tif (workspace !== void 0) try {\n\t\t\t\tawait workspace.attachSession(childId);\n\t\t\t} catch (error) {\n\t\t\t\tthrow new RemoteError("session/workspace-attach-failed", `session "${childId}" was forked but could not attach to workspace "${workspace.id}": ${String(error)}`, {\n\t\t\t\t\tsessionId: childId,\n\t\t\t\t\tworkspaceId: workspace.id\n\t\t\t\t});\n\t\t\t}\n\t\t\treturn { sessionId: childId };\n\t\t} catch (e_1) {\n\t\t\tenv_1.error = e_1;\n\t\t\tenv_1.hasError = true;\n\t\t} finally {\n\t\t\t__disposeResources$3(env_1);\n\t\t}\n\t}\n\t/**\n\t* Admit one prompt after Agent and attachment validation; the Remote method\n\t* has already validated the content and built the durable message source.\n\t* @param request - Session identity, prompt content, and delivery mode.\n\t* @param source - the `user-rpc` source recorded on the accepted message.\n\t* @returns acknowledgement that the Agent accepted the prompt.\n\t*/\n\tasync prompt(request, source) {\n\t\tconst agent = await this.resolveAgent(request.sessionId);\n\t\tif (hasPromptRequest(agent, request.requestId)) return { accepted: true };\n\t\tconst hasImage = request.content.some((part) => part.type === "image");\n\t\tconst admit = async () => {\n\t\t\ttry {\n\t\t\t\tconst env_2 = {\n\t\t\t\t\tstack: [],\n\t\t\t\t\terror: void 0,\n\t\t\t\t\thasError: false\n\t\t\t\t};\n\t\t\t\ttry {\n\t\t\t\t\tif (hasImage) {\n\t\t\t\t\t\tconst current = this.agents.selectionFor(agent).current;\n\t\t\t\t\t\tconst model = await this.ctx.llm.resolveModelInfo(current.provider, current.model);\n\t\t\t\t\t\tif (model.inputModalities !== void 0 && !model.inputModalities.includes("image")) throw new RemoteError("session/attachment-invalid", `Model "${current.model}" does not support image input.`, { reason: "MODEL_DOES_NOT_SUPPORT_IMAGES" });\n\t\t\t\t\t}\n\t\t\t\t\tconst admission = resolvePromptFileReceipts(request.content, (receiptId) => this.ctx.fileUploads.resolve(agent, receiptId));\n\t\t\t\t\tconst message = createUserMessage({\n\t\t\t\t\t\tcontent: await this.ctx.attachments.admitPromptContent(admission.content),\n\t\t\t\t\t\tsource\n\t\t\t\t\t});\n\t\t\t\t\tif (this.ctx.agents.get(agent.id) !== agent) throw new RemoteError("session/not-found", `session "${agent.id}" was disposed during prompt admission`, { sessionId: agent.id });\n\t\t\t\t\tconst binding = __addDisposableResource$3(env_2, this.ctx.fileUploads.bindPrompt(agent, admission.receiptIds, request.requestId), false);\n\t\t\t\t\tif (request.mode === "steer") agent.steer(message);\n\t\t\t\t\telse agent.followup(message);\n\t\t\t\t\tbinding.commit();\n\t\t\t\t} catch (e_2) {\n\t\t\t\t\tenv_2.error = e_2;\n\t\t\t\t\tenv_2.hasError = true;\n\t\t\t\t} finally {\n\t\t\t\t\t__disposeResources$3(env_2);\n\t\t\t\t}\n\t\t\t} catch (error) {\n\t\t\t\tif (remoteErrorOf(error) !== void 0) throw error;\n\t\t\t\tif (error instanceof AttachmentError) throw new RemoteError("session/attachment-invalid", error.message, { reason: error.code });\n\t\t\t\tthrow new RemoteError("session/agent-busy", "prompt rejected", { reason: String(error) });\n\t\t\t}\n\t\t\treturn { accepted: true };\n\t\t};\n\t\treturn hasImage ? this.agents.serializeImageAdmission(agent, admit) : admit();\n\t}\n\tasync requireModel(selection) {\n\t\tif (!await modelAvailable(this.ctx, selection)) throw new RemoteError("session/model-unavailable", "Select an available model before sending a message.", {\n\t\t\tprovider: selection.provider,\n\t\t\tmodel: selection.model\n\t\t});\n\t}\n\t/**\n\t* Read one durable image after proving the Session log references it.\n\t* @param request - Session and attachment identities used for authorization.\n\t* @returns the durable attachment reference and base64-encoded bytes.\n\t*/\n\tasync attachment(request) {\n\t\tlet source;\n\t\ttry {\n\t\t\tsource = await this.readSessionState(request.sessionId);\n\t\t} catch (error) {\n\t\t\tif (error instanceof ApiSessionNotFound) throw new RemoteError("session/not-found", error.message, { sessionId: request.sessionId });\n\t\t\tthrow new RemoteError("gateway/internal", `attachment authorization unavailable for session "${request.sessionId}": ${String(error)}`, {});\n\t\t}\n\t\tconst ref = referencedImage(source.events, String(request.attachmentId));\n\t\tif (ref === void 0) throw new RemoteError("session/attachment-invalid", "Image is not referenced by this session.", { reason: "ATTACHMENT_NOT_REFERENCED" });\n\t\ttry {\n\t\t\tconst stored = await this.ctx.attachments.readImage(ref);\n\t\t\treturn {\n\t\t\t\tattachment: stored.ref,\n\t\t\t\tdata: Buffer.from(stored.data).toString("base64")\n\t\t\t};\n\t\t} catch (error) {\n\t\t\tif (error instanceof AttachmentError) throw new RemoteError("session/attachment-invalid", error.message, { reason: error.code });\n\t\t\tthrow new RemoteError("gateway/internal", "Unable to read image attachment.", {});\n\t\t}\n\t}\n\t/**\n\t* Mutate one pending Inbox occurrence, restoring an ordinary cold Agent when needed.\n\t* @param request - Session, queue item, and requested mutation.\n\t* @returns acknowledgement that the queue mutation was applied.\n\t*/\n\tasync updateQueue(request) {\n\t\tif (request.action.kind === "edit") {\n\t\t\tif (request.action.content.some((block) => block.type !== "text")) throw new RemoteError("session/attachment-invalid", "queue edits accept text content only", { reason: "QUEUE_EDIT_NON_TEXT" });\n\t\t\tif (!hasPromptContent(request.action.content)) throw new RemoteError("gateway/bad-request", "queue edit content must include non-whitespace text", {});\n\t\t}\n\t\tlet agent = this.ctx.agents.get(request.sessionId);\n\t\tif (agent === void 0) {\n\t\t\tconst found = await this.agents.resolveAgent(request.sessionId);\n\t\t\tif ("error" in found) {\n\t\t\t\tif (found.error.code !== "session/not-found") throw found.error;\n\t\t\t\tthrow new RemoteError("session/queue-item-not-found", "queued item is no longer pending", { itemId: request.itemId });\n\t\t\t}\n\t\t\tagent = found.agent;\n\t\t}\n\t\tif (hasApiSessionSubagentOwner(this.ctx, agent.session, agent)) {\n\t\t\tconst identity = this.ctx.sessionProjections.snapshot(agent.session, ["subagent"]).values.subagent;\n\t\t\tif (identity?.mode !== "continuable" || !agent.session.isOwnSeq(identity.seq)) throw apiSessionSubagentOwnershipError(request.sessionId);\n\t\t}\n\t\tconst nextTurn = agent.inbox.nextTurn.find((message) => message.id === request.itemId);\n\t\tconst nextStep = agent.inbox.nextStep.find((message) => message.id === request.itemId);\n\t\tconst located = nextTurn === void 0 ? nextStep === void 0 ? void 0 : {\n\t\t\ttarget: "next-step",\n\t\t\tmessage: nextStep\n\t\t} : {\n\t\t\ttarget: "next-turn",\n\t\t\tmessage: nextTurn\n\t\t};\n\t\tif (located === void 0) throw new RemoteError("session/queue-item-not-found", "queued item is no longer pending", { itemId: request.itemId });\n\t\tconst { target, message } = located;\n\t\tif (request.action.kind === "steer" && (target !== "next-turn" || agent.status !== "running")) throw new RemoteError("session/steer-unavailable", "current turn no longer accepts steering", { itemId: request.itemId });\n\t\tswitch (request.action.kind) {\n\t\t\tcase "edit":\n\t\t\t\tagent.inbox.replace(request.itemId, freezeMessage({\n\t\t\t\t\t...message,\n\t\t\t\t\tcontent: [...request.action.content]\n\t\t\t\t}));\n\t\t\t\tbreak;\n\t\t\tcase "remove": {\n\t\t\t\tagent.inbox.remove(request.itemId);\n\t\t\t\tconst source = message.source;\n\t\t\t\tif (source.kind === "user" && "rpcId" in source) this.ctx.fileUploads.retirePrompt(agent, source.rpcId);\n\t\t\t\tbreak;\n\t\t\t}\n\t\t\tcase "steer":\n\t\t\t\tagent.inbox.remove(request.itemId);\n\t\t\t\tagent.steer(message);\n\t\t\t\tbreak;\n\t\t\t/* v8 ignore next 2 -- closed-union exhaustiveness guard */\n\t\t\tdefault: assertNever(request.action, "queue action");\n\t\t}\n\t\treturn { accepted: true };\n\t}\n\t/**\n\t* Cancel one live ordinary Agent while retaining pending inbox work.\n\t* @param request - Session whose active Agent turn is cancelled.\n\t* @returns acknowledgement that cancellation was requested.\n\t*/\n\tcancel(request) {\n\t\tconst agent = this.ctx.agents.get(request.sessionId);\n\t\tif (agent === void 0) throw new RemoteError("session/not-found", `session "${request.sessionId}" not found (not attached)`, { sessionId: request.sessionId });\n\t\tif (hasApiSessionSubagentOwner(this.ctx, agent.session, agent)) throw apiSessionSubagentOwnershipError(request.sessionId);\n\t\tagent.cancel({ kind: "user" }, { keepInbox: true });\n\t\treturn { accepted: true };\n\t}\n\tasync resolveAgent(sessionId) {\n\t\tconst found = await this.agents.resolveAgent(sessionId);\n\t\tif ("error" in found) throw found.error;\n\t\treturn found.agent;\n\t}\n\trejectCreation(error) {\n\t\tif (remoteErrorOf(error) !== void 0) throw error;\n\t\tif (error instanceof ApiSessionPresetConflict) throw new RemoteError("agent-preset/conflict", error.message, {\n\t\t\tsessionId: error.sessionId,\n\t\t\trequestedPreset: error.requestedPreset\n\t\t});\n\t\tif (error instanceof ApiSessionCwdConflict) throw new RemoteError("session/conflict", error.message, {\n\t\t\tsessionId: error.sessionId,\n\t\t\trequestedCwd: error.requestedCwd,\n\t\t\t...error.existingCwd === void 0 ? {} : { existingCwd: error.existingCwd }\n\t\t});\n\t\tif (error instanceof ApiSessionSubagentOwnership) throw apiSessionSubagentOwnershipError(error.sessionId);\n\t\tthrow new RemoteError("gateway/internal", `failed to create session: ${String(error)}`, {});\n\t}\n\tasync readSessionState(sessionId) {\n\t\tconst attached = this.ctx.sessions.get(sessionId);\n\t\tif (attached !== void 0) return {\n\t\t\tid: attached.id,\n\t\t\theader: attached.header,\n\t\t\tevents: attached.snapshotEvents()\n\t\t};\n\t\tconst inspected = await inspectApiSession(this.ctx, sessionId);\n\t\treturn {\n\t\t\tid: inspected.meta.id,\n\t\t\theader: inspected.meta,\n\t\t\tevents: inspected.events\n\t\t};\n\t}\n\tasync forkWorkspace(source) {\n\t\tconst workspaces = this.ctx.workspaceRegistry.list();\n\t\tconst direct = workspaces.find((workspace) => workspace.sessionIds.includes(source.id));\n\t\tif (direct !== void 0 || source.origin !== "subagent") return direct;\n\t\tconst lineage = await this.ctx.sessionQuery.traceSession(source.id);\n\t\tfor (const ancestor of lineage.ancestors) {\n\t\t\tconst workspace = workspaces.find((candidate) => candidate.sessionIds.includes(ancestor.header.id));\n\t\t\tif (workspace !== void 0) return workspace;\n\t\t}\n\t}\n};\n\nreturn SessionCommandController;',
)();
const outputRoot = fileURLToPath(
  new URL("../../../../../.tmp/20261124-second-opinion-history/implementation/", import.meta.url),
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
      yield { type: "text-delta", index: 0, text: "**Offline opinion**" };
      yield { type: "finish", reason: { kind: "stop" } };
    },
  }),
});
new AgentLoop(ctx, { agents: [], maxParallelToolCalls: { get: () => 10 } });
const source = ctx.sessions.create("source", { meta: { cwd: "E:/Projects/agent-workspace" } });
source.append("turn/start", { turn: 1 });
source.append("step/start", { turn: 1, step: 1 });
source.append(
  "user/message",
  createUserMessage({ content: [{ type: "text", text: "Question" }], source: { kind: "user" } }),
  { surfaceOp: "append" },
);
const a = createAssistantMessage({
  content: [{ type: "text", text: "A answer" }],
  source: { provider: "offline", model: "A" },
});
source.append(
  "assistant/message",
  { turn: 1, step: 1, message: a, stream: [] },
  { surfaceOp: "append" },
);
source.append("step/end", { turn: 1, step: 1 });
source.append("turn/end", { turn: 1, reason: { kind: "completed" } });
const selections = new WeakMap();
const attached = [];
ctx.provide("sessionController", {
  agents: {
    presetForSession: () => undefined,
    composeAgent: async () => ({
      setup: async (c, agent) => {
        const selection = { current: { provider: "offline", model: "A" } };
        selections.set(agent, selection);
        installModelSelection(c, selection);
      },
    }),
    selectForNextRequest(agent, selection) {
      selections.get(agent).current = selection;
      agent.session.append("model/selection", selection);
    },
  },
  commands: new HostCommands(
    {
      workspaceRegistry: {
        list: () => [{ sessionIds: ["source"], attachSession: async (id) => attached.push(id) }],
      },
    },
    null,
    "",
  ),
});
new SessionQueryEngine(ctx);
const routes = new Map();
ctx.provide("connection", {
  fetch: {
    register(r) {
      routes.set(r.path, r.fetch);
      return () => routes.delete(r.path);
    },
  },
});
const guidance = fs.readFileSync(
  new URL("../../../dsh-model-guidance/index.js", import.meta.url),
  "utf8",
);
const body = guidance
  .slice(guidance.indexOf("export function apply"))
  .replace("export function apply", "function apply");
new Function("ctx", "config", body + "\napply(ctx,config);")(ctx, {
  data: {
    get: () => ({ guides: { b: { text: "B GUIDANCE" } }, bindings: { offline: { B: "b" } } }),
  },
});
process.env.DSH_HOME = outputRoot;
fs.mkdirSync(process.env.DSH_HOME, { recursive: true });
await startBackend(ctx, { defaultPrompt: { get: () => "Give your opinion" } }, createAdapter(ctx));
async function api(path, data) {
  const url = "http://local/api/local-second-opinion/" + path;
  const r = await routes.get(new URL(url).pathname)(
    new Request(url, data ? { method: "POST", body: JSON.stringify(data) } : {}),
  );
  const out = await r.json();
  assert.equal(r.status, 200, JSON.stringify(out));
  return out;
}
const candidate = await api("invite", {
  sessionId: "source",
  anchorMessageId: a.id,
  requestId: crypto.randomUUID(),
  provider: "offline",
  model: "B",
});
assert.equal(candidate.childSessionId, undefined);
let item;
for (let i = 0; i < 200; i++) {
  item = (await api("state?sessionId=source")).candidates.find((c) => c.id === candidate.id);
  if (item.canContinue || item.status === "error") break;
  await new Promise((r) => setTimeout(r, 10));
}
assert.equal(item.status, "completed", JSON.stringify(item));
assert.equal(item.text, "**Offline opinion**");
assert.ok(
  requests
    .at(-1)
    .messages.some(
      (m) => m.role === "system" && m.content.some((b) => b.text?.includes("B GUIDANCE")),
    ),
);
assert.equal((requests.at(-1).tools ?? []).length, 0);
const branched = await api("continue", { sessionId: "source", id: item.id });
assert.ok(ctx.sessions.get(branched.sessionId));
assert.equal(
  ctx.sessions.get(branched.sessionId).deriveMessages().at(-1).content[0].text,
  "**Offline opinion**",
);
assert.equal(attached.at(-1), branched.sessionId);
assert.deepEqual(await api("continue", { sessionId: "source", id: item.id }), branched);
assert.equal(requests.length, 1);
console.log(
  "PASS: actual backend and adapter; real AgentLoop/Session/Tools, B guidance, one visible reply, no tools, deferred normal create, fixed stored reply, repeated continue without generation. Controller preset composition and LLM mocked.",
);
