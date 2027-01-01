import test from "node:test";
import assert from "node:assert/strict";
import { createRuntimeStartup } from "../src/runtime/runtime-startup.js";

function setup(overrides = {}) {
  const calls = [];
  const logger = { error: (...args) => calls.push(["error", ...args]) };
  const base = {
    templateBoot: false,
    bridgeControlPlane: "legacy",
    bridgeModuleManager: {
      reconcile: async () => ({ modules: [] }),
    },
    qqModule: { start: async () => calls.push("qq") },
    onebotModule: { start: async () => calls.push("onebot") },
    logger,
    setTemplateReady: (value) => calls.push(["templateReady", value]),
    refreshBotRoute: () => calls.push("refresh"),
    followUp: { start: async () => calls.push("followUp") },
    scenarioScheduler: { start: async () => calls.push("scenario") },
    backgroundRunner: { start: async () => calls.push("background") },
  };
  return { calls, start: createRuntimeStartup({ ...base, ...overrides }) };
}

test("legacy startup starts adapters and background producers", async () => {
  const { calls, start } = setup();
  await start();
  assert.deepEqual(calls, ["qq", "onebot", "refresh", "followUp", "scenario", "background"]);
});

test("module startup reconciles modules and reports failures", async () => {
  const { calls, start } = setup({
    bridgeControlPlane: "modules",
    bridgeModuleManager: {
      reconcile: async () => ({ modules: [{ moduleId: "x", ok: false, error: new Error("bad") }] }),
    },
  });
  await start();
  assert.equal(calls[0][0], "error");
  assert.equal(calls[0][1], "bridge module x failed to reconcile");
  assert.deepEqual(calls.slice(1), ["refresh", "followUp", "scenario", "background"]);
});

test("template startup enables template readiness and skips legacy producers", async () => {
  const { calls, start } = setup({ templateBoot: true });
  await start();
  assert.deepEqual(calls, [["templateReady", true], "refresh", "background"]);
});
