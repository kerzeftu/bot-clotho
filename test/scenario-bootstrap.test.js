import test from "node:test";
import assert from "node:assert/strict";
import { createScenarioRuntime } from "../src/runtime/scenario-bootstrap.js";

class Coordinator {
  constructor(options) {
    this.options = options;
    this.ticks = 0;
  }
  async init() { return { ok: true }; }
  tick() { this.ticks += 1; }
}

class Scheduler {
  constructor() { this.entries = []; }
  register(name, entry) { this.entries.push({ name, entry }); }
}

test("scenario runtime assembles coordinators and one scheduler", async () => {
  const followUp = { tick() {} };
  const idleExit = { tick() {} };
  const qzoneScenario = { tick() {} };
  const runtime = await createScenarioRuntime({
    storage: {},
    getConfig: () => ({}),
    getPersona: () => ({}),
    stage3: {},
    governance: {},
    activity: {},
    store: {},
    readGate: {},
    candidateService: {},
    deliver() {},
    followUp,
    idleExit,
    qzoneScenario,
    FirstContactCoordinatorClass: Coordinator,
    GroupParticipationCoordinatorClass: Coordinator,
    GoodnightCoordinatorClass: Coordinator,
    ScenarioSchedulerClass: Scheduler,
  });

  assert.ok(runtime.firstContact instanceof Coordinator);
  assert.ok(runtime.groupParticipation instanceof Coordinator);
  assert.ok(runtime.goodnight instanceof Coordinator);
  assert.deepEqual(runtime.scenarioScheduler.entries.map(({ name }) => name), [
    "follow-up",
    "idle-exit",
    "group-participation",
    "goodnight",
    "qzone-scenario",
  ]);
  runtime.scenarioScheduler.entries.forEach(({ entry }) => entry.tick());
  assert.equal(runtime.firstContact.ticks, 0);
  assert.equal(runtime.groupParticipation.ticks, 1);
  assert.equal(runtime.goodnight.ticks, 1);
});

test("scenario runtime preserves lifecycle failure", async () => {
  class FailedCoordinator extends Coordinator {
    async init() { return { ok: false, code: "restore_failed" }; }
  }
  await assert.rejects(
    () => createScenarioRuntime({
      storage: {}, getConfig() {}, getPersona() {}, stage3: {}, governance: {},
      activity: {}, store: {}, readGate: {}, candidateService: {}, deliver() {},
      followUp: { tick() {} }, idleExit: { tick() {} }, qzoneScenario: { tick() {} },
      FirstContactCoordinatorClass: FailedCoordinator,
      GroupParticipationCoordinatorClass: Coordinator,
      GoodnightCoordinatorClass: Coordinator,
      ScenarioSchedulerClass: Scheduler,
    }),
    /初见生命周期恢复失败：restore_failed/,
  );
});
