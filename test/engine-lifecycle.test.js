import assert from "node:assert/strict";
import test from "node:test";
import { Engine } from "../src/engine.js";
import { ConversationDeliveryQueue } from "../src/gateway/delivery.js";
import { createSentMessageRegistry } from "../src/gateway/self-message.js";
import { CorrectionCoordinator } from "../src/gateway/correction.js";
import { createConversationReplyState } from "../src/runtime/conversation-reply-state.js";
import { createGatewayStateRegistry } from "../src/gateway/state-registry.js";
import { createEventState } from "../src/runtime/event-state.js";

test("Engine close is idempotent and rejects new work", async () => {
  const engine = new Engine({
    getConfig: async () => ({}),
    store: {},
    services: { memory: { flush: async () => true } },
  });
  assert.deepEqual(await engine.close(), { closed: true, alreadyClosed: false });
  assert.deepEqual(await engine.close(), { closed: true, alreadyClosed: true });
  assert.deepEqual(await engine.handle({
    id: "closed",
    channel: "local",
    scope: "private",
    userId: "u",
    conversationId: "u",
    text: "hi",
  }), { ok: false, handled: false, reason: "engine_closed" });
  assert.equal((await engine.generate({})).failure.code, "engine_closed");
});

test("CorrectionCoordinator close is idempotent and rejects new work", async () => {
  const corrections = new CorrectionCoordinator({ deliver: async () => ({ status: "sent" }) });
  assert.deepEqual(corrections.close(), { closed: true, alreadyClosed: false, cancelled: 0 });
  assert.deepEqual(corrections.close(), { closed: true, alreadyClosed: true });
  assert.deepEqual(await corrections.handle({}), { status: "cancelled", reason: "shutdown" });
});

test("conversation reply state deduplicates turns and clears on close", () => {
  const state = createConversationReplyState();
  const request = { event: { channel: "local", text: "hi" } };
  const turnView = { turnId: "turn-1" };
  const prepared = { userText: "hi", planInput: {} };
  const first = state.replyFor({ prepared, turnView, request, outcome: { reply: { text: "ok" } }, config: {} });
  const second = state.replyFor({ prepared, turnView, request, outcome: { reply: { text: "changed" } }, config: {} });
  assert.equal(second, first);
  state.forget(turnView.turnId);
  const third = state.replyFor({ prepared, turnView, request, outcome: { reply: { text: "new" } }, config: {} });
  assert.notEqual(third, first);
  assert.deepEqual(state.close(), { closed: true });
});

test("gateway state registry closes registered resources once and reports failures", async () => {
  const registry = createGatewayStateRegistry();
  const events = [];
  registry.register("first", { close: () => events.push("first") });
  registry.register("second", { close: async () => events.push("second") });
  assert.equal(registry.size, 2);
  assert.deepEqual(await registry.close(), { closed: true });
  assert.deepEqual(events, ["first", "second"]);
  assert.deepEqual(await registry.close(), { closed: true, alreadyClosed: true });
  assert.throws(() => registry.register("late", { close() {} }), /registry is closed/);
});

test("event state deduplicates, bounds cache, and closes in-flight registry", () => {
  const state = createEventState({ maxReceived: 2 });
  state.remember("a", { status: "done" });
  state.remember("b", { status: "done" });
  state.remember("c", { status: "done" });
  assert.equal(state.cached("a"), undefined);
  assert.deepEqual(state.cached("c"), { status: "done" });
  const pending = Promise.resolve("ok");
  state.begin("work", pending);
  assert.deepEqual(state.inflightValues(), [pending]);
  state.finish("work");
  assert.deepEqual(state.inflightValues(), []);
  assert.deepEqual(state.close(), { closed: true });
  assert.deepEqual(state.close(), { closed: true, alreadyClosed: true });
});

test("sent message registry close clears bounded process state", () => {
  const registry = createSentMessageRegistry();
  const token = registry.begin("route");
  registry.remember("route", "message");
  assert.equal(registry.has("route", "message"), true);
  registry.end("route", token);
  assert.deepEqual(registry.close(), { closed: true });
  assert.equal(registry.has("route", "message"), false);
});

test("ConversationDeliveryQueue close cancels pending work and rejects new work", async () => {
  const queue = new ConversationDeliveryQueue({ sleep: async () => new Promise(() => {}) });
  const pending = queue.enqueue("route", { delayMs: 10, run: async () => "sent" });
  await queue.close();
  await assert.rejects(pending, /消息已被更新的输入取消/);
  await assert.rejects(queue.enqueue("route", { run: async () => "sent" }), /消息已被更新的输入取消/);
});
