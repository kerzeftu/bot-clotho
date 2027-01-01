import test from "node:test";
import assert from "node:assert/strict";
import { createGovernanceRuntime } from "../src/runtime/governance-bootstrap.js";

test("governance bootstrap initializes source, identity, lists, hub and read gate", async () => {
  const calls = [];
  class Identity { constructor(storage) { calls.push(["identity", storage]); } }
  class Sources {
    constructor(storage) { calls.push(["sources", storage]); }
    async init() { calls.push("sources.init"); return { ok: true }; }
  }
  class Lists { constructor(storage) { calls.push(["lists", storage]); } }
  class Hub { constructor(options) { calls.push(["hub", options]); } }
  class Gate { constructor(options) { calls.push(["gate", options]); } }
  const result = await createGovernanceRuntime({
    storage: "storage",
    journal: "journal",
    logger: "logger",
    IdentityServiceClass: Identity,
    SourceServiceClass: Sources,
    ListServiceClass: Lists,
    GovernanceHubClass: Hub,
    ReadGateClass: Gate,
  });
  assert.ok(result.identity instanceof Identity);
  assert.ok(result.sources instanceof Sources);
  assert.ok(result.lists instanceof Lists);
  assert.ok(result.hub instanceof Hub);
  assert.ok(result.readGate instanceof Gate);
  assert.equal(calls[1][0], "sources");
  assert.equal(calls[2], "sources.init");
});
