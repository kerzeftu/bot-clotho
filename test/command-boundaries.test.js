import test from "node:test";
import assert from "node:assert/strict";
import { createCommandBoundaries } from "../src/runtime/command-boundaries.js";

class BindingRouter {
  constructor(options) { this.options = options; }
  sendControl() { return "sent"; }
}
class Preference {
  constructor(options) { this.options = options; }
}

test("command boundaries assemble binding and preference commands", () => {
  const identity = {};
  const binding = {};
  const relationships = {};
  const result = createCommandBoundaries({
    identity, binding, relationships, getConfig() {}, gate: {},
    canDeliver() {}, sendControl() {},
    BindingCommandRouterClass: BindingRouter,
    GoodnightPreferenceCommandClass: Preference,
  });
  assert.ok(result.bindingRouter instanceof BindingRouter);
  assert.ok(result.goodnightPreference instanceof Preference);
  assert.equal(result.bindingRouter.options.binding, binding);
  assert.equal(result.goodnightPreference.options.identity, identity);
});
