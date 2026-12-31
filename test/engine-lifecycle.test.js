import assert from "node:assert/strict";
import test from "node:test";
import { Engine } from "../src/engine.js";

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
