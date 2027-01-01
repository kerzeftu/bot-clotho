import test from "node:test";
import assert from "node:assert/strict";
import { createReconnectHandler } from "../src/runtime/reconnect.js";

function deps(overrides = {}) {
  const calls = [];
  const modules = {
    close: async () => ({ modules: [] }),
    reconcile: async () => ({ modules: [] }),
  };
  const qqModule = {
    stop: async () => calls.push("qq.stop"),
    start: async () => calls.push("qq.start"),
    status: async () => ({ state: "qq" }),
  };
  const onebotModule = {
    stop: async () => calls.push("onebot.stop"),
    start: async () => calls.push("onebot.start"),
    status: async () => ({ state: "onebot" }),
  };
  const bridges = { status: async () => ({ state: "bridges" }) };
  const qzoneEdge = { invalidateSession: () => calls.push("invalidate") };
  const typing = { stopAll: () => calls.push("typing.stopAll") };
  const refreshBotRoute = () => calls.push("refresh");
  return {
    calls,
    handler: createReconnectHandler({
      templateBoot: false,
      getConfig: () => ({ bridges: { templates: { active: false } } }),
      typing,
      bridgeControlPlane: "legacy",
      bridgeModuleManager: modules,
      qzoneEdge,
      refreshBotRoute,
      qqModule,
      onebotModule,
      bridges,
      ...overrides,
    }),
  };
}

test("reconnect restarts legacy modules and reports status", async () => {
  const { handler, calls } = deps();
  const result = await handler();
  assert.equal(result.status, "ok");
  assert.deepEqual(calls, ["typing.stopAll", "qq.stop", "onebot.stop", "qq.start", "onebot.start", "invalidate", "refresh"]);
  assert.deepEqual(result.qq, { state: "qq" });
  assert.deepEqual(result.onebot, { state: "bridges" });
});

test("reconnect reconciles module control plane and aggregates failures", async () => {
  const { handler, calls } = deps({
    bridgeControlPlane: "modules",
    bridgeModuleManager: {
      close: async () => ({ modules: [{ moduleId: "a", ok: false, error: new Error("stop") }] }),
      reconcile: async () => ({ modules: [{ moduleId: "b", ok: false, error: new Error("start"), instanceResults: [{ instanceId: "i", ok: false, error: new Error("instance") }] }] }),
    },
  });
  const result = await handler();
  assert.equal(result.status, "partial");
  assert.deepEqual(result.errors, ["a: stop", "b: start", "b/i: instance"]);
  assert.deepEqual(calls, ["typing.stopAll", "invalidate", "refresh"]);
});

test("reconnect refuses template control-plane changes", async () => {
  const { handler, calls } = deps({ templateBoot: true });
  const result = await handler();
  assert.equal(result.status, "partial");
  assert.deepEqual(calls, []);
});
