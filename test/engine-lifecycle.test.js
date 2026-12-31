import assert from "node:assert/strict";
import test from "node:test";
import { Engine } from "../src/engine.js";
import { ConversationDeliveryQueue } from "../src/gateway/delivery.js";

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

test("ConversationDeliveryQueue close cancels pending work and rejects new work", async () => {
  const queue = new ConversationDeliveryQueue({ sleep: async () => new Promise(() => {}) });
  const pending = queue.enqueue("route", { delayMs: 10, run: async () => "sent" });
  await queue.close();
  await assert.rejects(pending, /消息已被更新的输入取消/);
  await assert.rejects(queue.enqueue("route", { run: async () => "sent" }), /消息已被更新的输入取消/);
});
