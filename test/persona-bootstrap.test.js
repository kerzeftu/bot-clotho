import test from "node:test";
import assert from "node:assert/strict";
import { createPersonaRuntime } from "../src/runtime/persona-bootstrap.js";

test("persona bootstrap wires services and preserves resolved snapshot metadata", async () => {
  const calls = [];
  class Account { constructor(storage) { calls.push(["account", storage]); } }
  class Persona { constructor(storage) { calls.push(["persona", storage]); } }
  class Snapshot { constructor(storage) { calls.push(["snapshot", storage]); } }
  class Publish { constructor(storage, options) { calls.push(["publish", storage, options]); } }
  class Draft { constructor(storage) { calls.push(["draft", storage]); } }
  class Runtime {
    constructor(options) { calls.push(["runtime", options]); }
    async resolve(input) {
      calls.push(["resolve", input]);
      return { ok: true, value: { snapshot: { text: "xi" }, personaId: "p1", bindingRev: 2, packageRev: 3, bindingActive: true, personaSource: "bound" } };
    }
  }
  const result = createPersonaRuntime({
    storage: "storage",
    getConfig: () => ({ persona: {} }),
    AccountServiceClass: Account,
    PersonaServiceClass: Persona,
    PersonaSnapshotServiceClass: Snapshot,
    PersonaPublishServiceClass: Publish,
    PersonaDraftServiceClass: Draft,
    PersonaRuntimeClass: Runtime,
  });
  const resolved = await result.resolveScenarioPersona({ routeId: "r1", purpose: "memory", pinned: { rev: 1 } });
  assert.deepEqual(resolved, { text: "xi", personaId: "p1", bindingRev: 2, packageRev: 3, bindingActive: true, personaSource: "bound" });
  assert.equal(calls.filter((entry) => entry[0] === "resolve").length, 1);
});
