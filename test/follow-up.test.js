import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { ChatExitManager, ChatExitState } from "../src/chat-exit.js";
import { defaultConfig } from "../src/config.js";
import { FollowUpScheduler, buildFollowUpMessages } from "../src/follow-up.js";
import { Store } from "../src/store.js";

const noopLogger = { debug() {}, info() {}, warn() {}, error() {} };

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), "xiaoyu-follow-up-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = await new ChatExitState({ root, logger: noopLogger }).init();
  const store = await new Store(root).init();
  return { root, state, store };
}

const fixtureRoute = {
  platform: "onebot",
  namespace: "follow-up-test",
  botAccountId: "fixture-bot",
  conversationType: "private",
  conversationId: "follow-up-history",
};
let fixtureSequence = 0;

async function registerFixtureEvent(store, text) {
  fixtureSequence += 1;
  const now = Date.now();
  const result = await store.ledger.register({
    route: fixtureRoute,
    platformEventId: `follow-up-fixture-${fixtureSequence}`,
    kind: "message",
    direction: "in",
    senderId: "fixture-user",
    text: text ?? "",
    segments: [],
    occurredAt: now,
    receivedAt: now,
    originalTimestamp: null,
    replyToKey: null,
    epoch: "follow-up-fixture",
    sequence: fixtureSequence,
    metadata: {},
  });
  assert.equal(result.ok, true, result.message);
  return result.value.eventId;
}

async function appendUserFixture(store, key, text) {
  const eventId = await registerFixtureEvent(store, text);
  await store.append(key, [{ role: "user", sourceEventIds: [eventId] }]);
}

const followUpRoute = { ...fixtureRoute, conversationId: "10001" };

const readGateFixture = {
  access: async ({ event }) => ({ route: event?.fact?.route ?? followUpRoute }),
  captureSnapshot: async () => ({ sources: [], keys: [] }),
  snapshotIsCurrent: async () => true,
};

async function scheduledRouteEntry({
  state,
  at,
  dueAt,
  expiresAt,
  conversationId = "10001",
  userId = "10001",
}) {
  const route = { ...fixtureRoute, conversationId };
  const target = event({ conversationId, userId, fact: { route } });
  await state.markTerminated(target, {
    at,
    followUpAt: dueAt,
    expiresAt:
      expiresAt ??
      new Date(Date.parse(dueAt) + 30 * 60 * 1000).toISOString(),
    followUpMinutes: 30,
    followupReason: "等考试结果",
    followupShouldFollowUp: true,
    followUpStatus: "scheduled",
  });
  return target;
}

function configured(overrides = {}) {
  const config = structuredClone(defaultConfig);
  config.ai.apiKey = "follow-up-test-key";
  config.demo = false;
  config.policy.allowedUsers = [];
  return {
    ...config,
    ...overrides,
    ai: { ...config.ai, ...(overrides.ai ?? {}) },
    policy: { ...config.policy, ...(overrides.policy ?? {}) },
    followUp: {
      ...config.followUp,
      ...(overrides.followUp ?? {}),
      quietHours: {
        ...config.followUp.quietHours,
        ...(overrides.followUp?.quietHours ?? {}),
      },
    },
  };
}

function event(overrides = {}) {
  return {
    id: `follow-up-${Math.random()}`,
    channel: "onebot",
    userId: "10001",
    scope: "private",
    conversationId: "10001",
    text: "晚安",
    timestamp: Date.now(),
    ...overrides,
  };
}

function decision(minutes) {
  return {
    content: JSON.stringify({
      end_chat: true,
      confidence: 0.95,
      reason: "用户晚安",
      sticker_mood: "困倦",
      ...(minutes === undefined ? {} : { followup_minutes: minutes }),
    }),
    reasoningContent: "",
    toolCalls: [],
    rawMessage: { role: "assistant", content: "" },
  };
}

async function scheduledEntry({ state, store, at, dueAt, channel = "onebot" }) {
  const target = event({ channel });
  await state.markTerminated(target, {
    at,
    followUpAt: dueAt,
    followUpMinutes: 90,
    followupReason: "等考试结果",
    followupShouldFollowUp: true,
  });
  const key = JSON.stringify([channel, "private", "10001", "10001"]);
  await appendUserFixture(store, key, "晚安");
  return target;
}

test("chat exit schedules only valid fixed-window follow-ups locally", async (t) => {
  const { state } = await setup(t);
  const config = configured();
  let current = new Date("2026-10-19T12:00:00.000Z");
  let minutes = 5;
  const needsTime = [];
  const manager = await new ChatExitManager({
    state,
    logger: noopLogger,
    now: () => current,
    onNeedsTime: (context) => needsTime.push(context),
    chat: async () => decision(minutes),
  }).init();

  const minimum = await manager.evaluate({
    event: event({ conversationId: "minimum", userId: "minimum" }),
    config,
  });
  assert.equal(minimum.followUpStatus, "scheduled");
  assert.equal(minimum.followUpMinutes, 5);
  assert.equal(minimum.followUpAt, "2026-10-19T12:05:00.000Z");
  assert.equal(minimum.needsTime, false);
  assert.equal(
    (await state.getEntry(event({ conversationId: "minimum", userId: "minimum" })))
      .expiresAt,
    "2026-10-19T12:35:00.000Z",
  );

  for (const [value, expectedError] of [
    [4, /invalid_followup_minutes: 4/],
    [9999, /invalid_followup_minutes: 9999/],
    [undefined, /invalid_followup_minutes: missing/],
  ]) {
    minutes = value;
    const target = event({
      conversationId: `invalid-${String(value)}`,
      userId: `invalid-${String(value)}`,
    });
    const verdict = await manager.evaluate({ event: target, config });
    assert.equal(verdict.followUpStatus, "skipped");
    assert.equal(verdict.followUpMinutes, null);
    assert.equal(verdict.needsTime, false);
    const entry = await state.getEntry(target);
    assert.equal(entry.followUpStatus, "skipped");
    assert.match(entry.lastError, expectedError);
  }

  minutes = 100;
  const normalTarget = event({ conversationId: "normal", userId: "normal" });
  const normal = await manager.evaluate({ event: normalTarget, config });
  assert.equal(normal.followUpStatus, "scheduled");
  assert.equal(normal.followUpMinutes, 100);
  const normalEntry = await state.getEntry(normalTarget);
  assert.equal(normalEntry.followUpAt, normal.followUpAt);
  assert.equal(normalEntry.expiresAt, "2026-10-19T14:10:00.000Z");

  current = new Date("2026-10-19T20:00:00.000Z");
  minutes = 90;
  const quietTarget = event({ conversationId: "quiet", userId: "quiet" });
  const quiet = await manager.evaluate({
    event: quietTarget,
    config: configured({ followUp: { quietHours: { start: 23, end: 8 } } }),
  });
  assert.equal(quiet.followUpStatus, "scheduled");
  assert.equal(quiet.followUpAt, "2026-10-20T00:00:00.000Z");
  assert.equal(
    (await state.getEntry(quietTarget)).expiresAt,
    "2026-10-20T00:30:00.000Z",
  );

  minutes = 100;
  const official = await manager.evaluate({
    event: event({ channel: "qq", conversationId: "official", userId: "official" }),
    config,
  });
  assert.equal(official.followUpStatus, "disabled");
  assert.equal(needsTime.length, 0);
});

test("legacy needs_time entries expire locally without calling the model", async (t) => {
  const { state, store } = await setup(t);
  const target = event();
  await state.markTerminated(target, {
    at: "2026-10-19T12:00:00.000Z",
    followUpStatus: "needs_time",
    lastError: "invalid_followup_minutes: missing",
  });
  let chatCalls = 0;
  let delivered = 0;
  const scheduler = new FollowUpScheduler({
    getConfig: async () => configured(),
    state,
    store,
    now: () => new Date("2026-10-19T12:01:00.000Z"),
    logger: noopLogger,
    chat: async () => {
      chatCalls += 1;
      return { content: "不该生成" };
    },
    deliver: async () => {
      delivered += 1;
      return { status: "sent" };
    },
  });

  const result = await scheduler.resolvePendingTimes();
  assert.deepEqual(result, { expired: 1 });
  assert.equal(chatCalls, 0);
  assert.equal(delivered, 0);
  const entry = await state.getEntry(target);
  assert.equal(entry.followUpStatus, "expired");
  assert.equal(entry.lastError, "legacy_needs_time_no_local_time");
  assert.equal(entry.followUpAt, null);
});

test("execution-time quiet hours skip the follow-up without sliding its window", async (t) => {
  const { state, store } = await setup(t);
  const target = await scheduledEntry({
    state,
    store,
    at: "2026-10-19T12:00:00.000Z",
    dueAt: "2026-10-19T20:00:00.000Z",
  });
  let chatCalls = 0;
  let delivered = 0;
  const scheduler = new FollowUpScheduler({
    getConfig: async () =>
      configured({ followUp: { quietHours: { start: 23, end: 8 } } }),
    state,
    store,
    now: () => new Date("2026-10-19T20:00:00.000Z"),
    logger: noopLogger,
    chat: async () => {
      chatCalls += 1;
      return { content: "不该发送" };
    },
    deliver: async () => {
      delivered += 1;
      return { status: "sent" };
    },
  });

  const result = await scheduler.tick();
  assert.equal(result.processed, 1);
  assert.equal(result.results[0].status, "skipped");
  assert.equal(result.results[0].reason, "quiet_hours");
  assert.equal(chatCalls, 0);
  assert.equal(delivered, 0);
  const entry = await state.getEntry(target);
  assert.equal(entry.followUpStatus, "skipped");
  assert.equal(entry.lastError, "quiet_hours");
  assert.equal(entry.followUpAt, "2026-10-19T20:00:00.000Z");
});

test("paused or offline follow-ups retry inside the window and send once", async (t) => {
  const { state, store } = await setup(t);
  const target = await scheduledRouteEntry({
    state,
    at: "2026-10-19T12:00:00.000Z",
    dueAt: "2026-10-19T13:30:00.000Z",
    expiresAt: "2026-10-19T14:00:00.000Z",
  });
  let paused = true;
  let ready = false;
  let current = new Date("2026-10-19T13:31:00.000Z");
  let chatCalls = 0;
  const delivered = [];
  const scheduler = new FollowUpScheduler({
    getConfig: async () => configured({ policy: { paused } }),
    state,
    store,
    now: () => current,
    logger: noopLogger,
    isReady: () => ready,
    readGate: readGateFixture,
    chat: async () => {
      chatCalls += 1;
      return { content: "忙完了吗？" };
    },
    deliver: async (deliveryEvent) => {
      delivered.push(deliveryEvent.conversationId);
      return { status: "sent" };
    },
  });

  await scheduler.tick();
  assert.equal(chatCalls, 0);
  assert.equal(delivered.length, 0);
  let entry = await state.getEntry(target);
  assert.equal(entry.followUpStatus, "scheduled");
  assert.equal(entry.lastError, "not_ready");

  paused = false;
  current = new Date("2026-10-19T13:36:00.000Z");
  await scheduler.tick();
  assert.equal(chatCalls, 0);
  assert.equal(delivered.length, 0);
  entry = await state.getEntry(target);
  assert.equal(entry.followUpStatus, "scheduled");
  assert.equal(entry.lastError, "onebot_not_ready");

  ready = true;
  current = new Date("2026-10-19T13:41:00.000Z");
  const result = await scheduler.tick();
  assert.equal(result.results[0].status, "sent");
  assert.deepEqual(delivered, ["10001"]);
  assert.equal(chatCalls, 1);
  entry = await state.getEntry(target);
  assert.equal(entry.followUpStatus, "sent");
  assert.equal(entry.followUpAt, "2026-10-19T13:30:00.000Z");
  assert.equal(entry.expiresAt, "2026-10-19T14:00:00.000Z");

  await scheduler.tick();
  assert.equal(delivered.length, 1);
});



test("follow-up reads only the target conversation's structured short state", async (t) => {
  const { state, store } = await setup(t);
  for (const conversationId of ["structured-a", "structured-b"]) {
    await scheduledRouteEntry({
      state,
      at: "2026-10-19T12:00:00.000Z",
      dueAt: "2026-10-19T13:30:00.000Z",
      conversationId,
      userId: conversationId,
    });
  }

  const structured = new Map([
    [
      "structured-a",
      {
        topic: "A 的结构化话题",
        unfinished: "A 的未完成事项",
        unfinishedItems: [{ text: "A 的未完成事项", status: "open" }],
        preference: "A 的交流偏好",
        userEmotion: { emotion: "anxious", intensity: 0.7 },
        commonMemes: [{ text: "A 的共同梗" }],
      },
    ],
    [
      "structured-b",
      {
        topic: "B 的结构化话题",
        unfinished: "B 的未完成事项",
        unfinishedItems: [{ text: "B 的未完成事项", status: "open" }],
        preference: "B 的交流偏好",
        userEmotion: { emotion: "happy", intensity: 0.4 },
        commonMemes: [{ text: "B 的共同梗" }],
      },
    ],
  ]);
  const visibleEvents = [];
  const delivered = [];
  const prompts = [];
  const scheduler = new FollowUpScheduler({
    getConfig: async () => configured(),
    state,
    store,
    conversationState: {
      async visibleContext(caller) {
        visibleEvents.push(caller);
        const context = structured.get(caller.userId);
        return {
          profile: {
            relationship: {
              label: caller.userId === "structured-a" ? "熟悉" : "刚认识",
            },
            preferences: ["short_replies"],
            boundaries: caller.userId === "structured-a" ? ["topic"] : [],
          },
          contexts: context ? [{ ...context, scope: "private" }] : [],
          global: { emotion: "hurt", marker: "GLOBAL-MARKER" },
        };
      },
    },
    now: () => new Date("2026-10-19T13:31:00.000Z"),
    logger: noopLogger,
    readGate: readGateFixture,
    chat: async (request) => {
      prompts.push(request.messages[1].content);
      return { content: "后来怎样了？" };
    },
    deliver: async (deliveryEvent) => {
      delivered.push(deliveryEvent.conversationId);
      return { status: "sent" };
    },
  });

  await scheduler.tick();
  assert.equal(prompts.length, 2);
  assert.deepEqual(delivered.sort(), ["structured-a", "structured-b"]);
  assert.equal(visibleEvents.length, 2);
  assert.deepEqual(
    visibleEvents.map((caller) => caller.userId).sort(),
    ["structured-a", "structured-b"],
  );
  const promptA = prompts.find((prompt) => prompt.includes("A 的结构化话题"));
  const promptB = prompts.find((prompt) => prompt.includes("B 的结构化话题"));
  assert.ok(promptA && promptB);
  assert.doesNotMatch(promptA, /B 的结构化话题|B 的未完成事项|B 的共同梗/);
  assert.doesNotMatch(promptB, /A 的结构化话题|A 的未完成事项|A 的共同梗/);
  assert.match(promptA, /A 的未完成事项/);
  assert.match(promptA, /A 的共同梗/);
  assert.match(promptA, /喜欢短句/);
  assert.match(promptA, /不要追问他明确避开的话题/);
  assert.match(promptB, /B 的未完成事项/);
  assert.match(promptB, /B 的共同梗/);
  assert.doesNotMatch(promptA, /GLOBAL-MARKER/);
  assert.doesNotMatch(promptB, /GLOBAL-MARKER/);
});

test("invalid generated text is retried without delivery and the next attempt sends", async (t) => {
  const { state, store } = await setup(t);
  const target = await scheduledRouteEntry({
    state,
    at: "2026-10-19T12:00:00.000Z",
    dueAt: "2026-10-19T13:30:00.000Z",
  });
  let current = new Date("2026-10-19T13:31:00.000Z");
  let chatCalls = 0;
  let delivered = 0;
  const scheduler = new FollowUpScheduler({
    getConfig: async () => configured(),
    state,
    store,
    now: () => current,
    logger: noopLogger,
    readGate: readGateFixture,
    chat: async () => {
      chatCalls += 1;
      return {
        content: chatCalls === 1 ? " " : "忙完了吗？",
        reasoningContent: "",
        toolCalls: [],
        rawMessage: {},
      };
    },
    deliver: async () => {
      delivered += 1;
      return { status: "sent", sentUnits: [{ kind: "text", unitId: "u-invalid-retry", text: "忙完了吗？" }] };
    },
  });

  await scheduler.tick();
  assert.equal(chatCalls, 1);
  assert.equal(delivered, 0);
  let entry = await state.getEntry(target);
  assert.equal(entry.followUpStatus, "scheduled");
  assert.equal(entry.lastError, "invalid_follow_up_text");
  assert.equal(entry.followUpAttempts, 1);

  current = new Date("2026-10-19T13:36:00.000Z");
  const result = await scheduler.tick();
  assert.equal(result.results[0].status, "sent");
  assert.equal(chatCalls, 2);
  assert.equal(delivered, 1);
  entry = await state.getEntry(target);
  assert.equal(entry.followUpStatus, "sent");
});

test("late generation results are discarded after the user returns", async (t) => {
  const { state, store } = await setup(t);
  const target = await scheduledEntry({
    state,
    store,
    at: "2026-10-19T12:00:00.000Z",
    dueAt: "2026-10-19T13:30:00.000Z",
  });
  let started;
  let release;
  const startedPromise = new Promise((resolve) => {
    started = resolve;
  });
  const responsePromise = new Promise((resolve) => {
    release = resolve;
  });
  let delivered = 0;
  const scheduler = new FollowUpScheduler({
    getConfig: async () => configured(),
    state,
    store,
    now: () => new Date("2026-10-19T13:31:00.000Z"),
    logger: noopLogger,
    chat: async () => {
      started();
      return responsePromise;
    },
    deliver: async () => {
      delivered += 1;
      return { status: "sent" };
    },
  });

  const pending = scheduler.tick();
  await startedPromise;
  await state.clear(target);
  release({ content: "考试结果出来了吗？" });
  const result = await pending;
  assert.equal(result.results[0].status, "cancelled");
  assert.equal(delivered, 0);
  assert.equal(await state.getEntry(target), null);
});

test("consecutive generation failures are bounded and end as skipped", async (t) => {
  const { state, store } = await setup(t);
  const target = await scheduledRouteEntry({
    state,
    at: "2026-10-19T12:00:00.000Z",
    dueAt: "2026-10-19T13:30:00.000Z",
  });
  let current = new Date("2026-10-19T13:31:00.000Z");
  let calls = 0;
  let delivered = 0;
  const scheduler = new FollowUpScheduler({
    getConfig: async () => configured(),
    state,
    store,
    now: () => current,
    logger: noopLogger,
    chat: async () => {
      calls += 1;
      throw new Error("generation unavailable");
    },
    deliver: async () => {
      delivered += 1;
      return { status: "sent" };
    },
  });

  await scheduler.tick();
  current = new Date("2026-10-19T13:36:00.000Z");
  await scheduler.tick();
  current = new Date("2026-10-19T13:41:00.000Z");
  await scheduler.tick();

  assert.equal(calls, 3);
  assert.equal(delivered, 0);
  const entry = await state.getEntry(target);
  assert.equal(entry.followUpStatus, "skipped");
  assert.match(entry.lastError, /generation_failed_retry_exhausted/);
});

test("a user message before the due time cancels the scheduled follow-up", async (t) => {
  const { state, store } = await setup(t);
  const target = await scheduledEntry({
    state,
    store,
    at: "2026-10-19T12:00:00.000Z",
    dueAt: "2026-10-19T13:30:00.000Z",
  });
  let delivered = 0;
  const scheduler = new FollowUpScheduler({
    getConfig: async () => configured(),
    state,
    store,
    now: () => new Date("2026-10-19T13:31:00.000Z"),
    logger: noopLogger,
    chat: async () => {
      throw new Error("should not generate");
    },
    deliver: async () => {
      delivered += 1;
      return { status: "sent" };
    },
  });

  await state.clear(target);
  const result = await scheduler.tick();
  assert.equal(result.processed, 0);
  assert.equal(delivered, 0);
  assert.equal(await state.getEntry(target), null);
});

test("follow-up prompt includes recent context and ignores unsupported channels", async (t) => {
  const { state, store } = await setup(t);
  const config = configured();
  const messages = buildFollowUpMessages({
    config,
    history: [
      { role: "user", content: "今天考试考完了" },
      { role: "assistant", content: "感觉怎么样？" },
      { role: "user", content: "晚安" },
    ],
    entry: { userId: "10001", terminatedAt: "2026-10-19T12:00:00.000Z" },
    now: new Date("2026-10-19T20:00:00.000Z"),
    timeZone: "Asia/Shanghai",
  });
  assert.match(messages[1].content, /今天考试考完了/);
  assert.match(messages[1].content, /晚安/);
  assert.match(messages[1].content, /2026/);

  const official = await state.markTerminated(
    event({ channel: "qq", conversationId: "qq-user", userId: "qq-user" }),
    {
      at: "2026-10-19T12:00:00.000Z",
      followUpAt: "2026-10-19T13:30:00.000Z",
      followUpMinutes: 90,
    },
  );
  let delivered = 0;
  const scheduler = new FollowUpScheduler({
    getConfig: async () => config,
    state,
    store,
    now: () => new Date("2026-10-19T13:31:00.000Z"),
    logger: noopLogger,
    chat: async () => {
      throw new Error("should not generate");
    },
    deliver: async () => {
      delivered += 1;
      return { status: "sent" };
    },
  });
  const result = await scheduler.tick();
  assert.equal(delivered, 0);
  assert.equal(result.results[0].reason, "unsupported_channel");
  assert.equal((await state.getEntry(event({ channel: "qq", conversationId: "qq-user", userId: "qq-user" })))?.followUpStatus, "skipped");
  assert.ok(official.followUpAt);
});
