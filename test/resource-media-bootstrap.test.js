import test from "node:test";
import assert from "node:assert/strict";
import { createResourceMediaRuntime } from "../src/runtime/resource-media-bootstrap.js";

test("resource/media bootstrap initializes stores, cleanup, and recovery", async () => {
  const calls = [];
  const resources = {
    async init() { calls.push("resources.init"); },
    async cleanup() { calls.push("resources.cleanup"); return { temporary: { removed: 1 }, expired: { cleaned: 2 } }; },
  };
  class ResourceRepositoryClass {
    constructor(options) { calls.push(["resources.constructor", options.root]); return resources; }
  }
  class InputMediaStoreClass {
    constructor(storage) { calls.push(["input.store", storage]); }
  }
  class MediaGenerationStoreClass {
    constructor(storage) { calls.push(["generation.store", storage]); }
  }
  const inputMedia = { kind: "input" };
  const generation = {
    async recover() { calls.push("generation.recover"); return { tasks: 1, attempts: 2 }; },
  };
  const logs = [];
  const result = await createResourceMediaRuntime({
    storage: "storage",
    stateRoot: "/state",
    sources: { sourceRecords: () => ({ ok: true }) },
    budget: "budget",
    logger: { info: (message) => logs.push(["info", message]), warn: (message) => logs.push(["warn", message]) },
    ResourceRepositoryClass,
    InputMediaStoreClass,
    MediaGenerationStoreClass,
    createInputMediaServiceImpl: (options) => { calls.push(["input.service", options.store]); return inputMedia; },
    createMediaGenerationServiceImpl: (options) => { calls.push(["generation.service", options.store]); return generation; },
  });

  assert.equal(result.resources, resources);
  assert.equal(result.inputMedia, inputMedia);
  assert.equal(result.generation, generation);
  assert.equal(calls[0][0], "resources.constructor");
  assert.equal(calls[1], "resources.init");
  assert.equal(calls[2], "resources.cleanup");
  assert.equal(calls[3][0], "input.store");
  assert.equal(calls[4][0], "input.service");
  assert.equal(calls[5][0], "generation.store");
  assert.equal(calls[6][0], "generation.service");
  assert.equal(calls[7], "generation.recover");
  assert.deepEqual(logs, [
    ["info", "资源清理：临时 1，过期 2"],
    ["info", "生成媒体恢复：任务 1，尝试 2"],
  ]);
});
