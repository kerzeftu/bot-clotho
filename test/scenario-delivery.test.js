import test from "node:test";
import assert from "node:assert/strict";
import { createScenarioDeliver } from "../src/runtime/scenario-delivery.js";

test("scenario delivery forwards the canonical prepared-plan boundary", async () => {
  const calls = [];
  const replyFlow = { deliverPreparedPlan: async (...args) => { calls.push(args); return "sent"; } };
  const onebot = { id: "onebot" };
  const deliver = createScenarioDeliver({ replyFlow, onebot });
  const result = await deliver({
    event: "event", reply: "reply", plan: "plan", access: "access",
    sourceEventIds: ["source"], inputVersion: 1, accessVersion: 2,
    signal: "signal", beforeSend: "before", onStatus: "status", ignored: true,
  });
  assert.equal(result, "sent");
  assert.deepEqual(calls, [[onebot, "event", "reply", {
    plan: "plan", access: "access", sourceEventIds: ["source"],
    inputVersion: 1, accessVersion: 2, signal: "signal",
    beforeSend: "before", onStatus: "status",
  }]]);
});
