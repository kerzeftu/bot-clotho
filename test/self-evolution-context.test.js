import test from "node:test";
import assert from "node:assert/strict";
import { routeKey } from "../src/core/keys.js";
import { defaultConfig } from "../src/config.js";
import { ContextBuilder, createLegacyContextSnapshot } from "../src/context-builder/index.js";
import {
  experienceScopeKey,
  isApplicableExperience,
  normalizeExperienceCandidate,
} from "../src/evolution/experience-candidate.js";

test("experience candidate applies only to its declared scope", () => {
  const candidate = normalizeExperienceCandidate({
    kind: "experience",
    owner: "user",
    scope: "private:u1",
    evidence: { sent: ["delivery-1"] },
    applicability: { scopes: ["private:u1"] },
    content: "用户在疲惫时更适合简短回复",
  });
  assert.equal(isApplicableExperience(candidate, { scope: "private:u1", owner: "user" }), true);
  assert.equal(isApplicableExperience(candidate, { scope: "group:g1", owner: "user" }), false);
});

test("experience candidate rejects invalid owner and missing scope", () => {
  assert.throws(() => normalizeExperienceCandidate({ kind: "fact", owner: "unknown", evidence: {} }), /owner/);
  assert.throws(() => normalizeExperienceCandidate({ kind: "fact", owner: "user", evidence: {} }), /scope/);
});

test("ContextBuilder filters experience memory by trusted persona, route and owner scope", async () => {
  const personaId = "persona-xi";
  const route = {
    platform: "qq",
    namespace: "clotho",
    botAccountId: "bot-1",
    conversationType: "private",
    conversationId: "10001",
  };
  const routeId = routeKey(route);
  const access = Object.freeze({
    personaId,
    routeId,
    route,
    actor: Object.freeze({
      identityId: "person-1",
      linkId: "link-1",
      refs: Object.freeze([{ platform: "qq", namespace: "clotho", externalId: "10001" }]),
    }),
    purpose: "chat",
    identityVersion: 1,
    permissionVersion: 1,
    writeAllowed: true,
    sharedRouteIds: Object.freeze([]),
  });
  const event = {
    id: "evt-1",
    channel: "qq",
    scope: "private",
    userId: "person-1",
    conversationId: "10001",
    text: "今天想喝点热茶",
    scopeKey: "scope-1",
    mergedCount: 1,
  };
  const snapshotResult = createLegacyContextSnapshot({
    access,
    persona: {
      id: "fallback/xi",
      name: "汐",
      systemPrompt: "你是汐。",
      studio: { packageId: "fallback/xi", revision: 1 },
    },
    event,
    accountId: "bot-account-1",
    sourceRefs: [],
  });
  assert.equal(snapshotResult.ok, true);
  const now = Date.UTC(2026, 11, 15, 0, 0, 0);
  const goodScope = experienceScopeKey({
    personaId,
    routeId,
    owner: "user",
    ownerRef: "person-1",
  });
  const wrongScope = experienceScopeKey({
    personaId,
    routeId,
    owner: "user",
    ownerRef: "person-2",
  });
  const selfScope = experienceScopeKey({ personaId, routeId, owner: "self" });
  const blocks = [
    {
      memoryId: "mem-good",
      key: "k-good",
      type: "experience",
      content: "用户疲劳时更适合短回复",
      status: "confirmed",
      importance: 7,
      experienceCandidate: normalizeExperienceCandidate({
        kind: "experience",
        owner: "user",
        scope: goodScope,
        evidence: {},
      }),
    },
    {
      memoryId: "mem-wrong",
      key: "k-wrong",
      type: "experience",
      content: "另一个人的经验",
      status: "confirmed",
      importance: 7,
      experienceCandidate: normalizeExperienceCandidate({
        kind: "experience",
        owner: "user",
        scope: wrongScope,
        evidence: {},
      }),
    },
    {
      memoryId: "mem-unscoped",
      key: "k-unscoped",
      type: "experience",
      content: "没有作用域元数据的旧经验",
      status: "confirmed",
      importance: 7,
    },
    {
      memoryId: "mem-self",
      key: "k-self",
      type: "experience",
      content: "自己在这个路由形成的经验",
      status: "confirmed",
      importance: 6,
      experienceCandidate: normalizeExperienceCandidate({
        kind: "experience",
        owner: "self",
        scope: selfScope,
        evidence: {},
      }),
    },
    {
      memoryId: "mem-legacy",
      key: "k-legacy",
      type: "preference",
      content: "旧偏好仍然保留",
      status: "confirmed",
      importance: 5,
    },
  ];
  const builder = new ContextBuilder({
    memoryService: {
      async read() {
        return { items: blocks, snapshot: { sources: [] }, partial: false };
      },
    },
    profileService: {
      async view() {
        return { fields: [], rendered: "", snapshot: { subjectKeys: [] } };
      },
    },
    readAdapter: {
      async state() {
        return { visibleState: {}, conversationContext: null, artifactIds: [] };
      },
      async history() {
        return [];
      },
    },
    config: structuredClone(defaultConfig),
    now: () => now,
  });
  const prompt = await builder.build(snapshotResult.snapshot, {
    event,
    config: structuredClone(defaultConfig),
    conversationKey: "conv-1",
    systemPrompt: "你是汐。",
    memoryKey: "memory-key",
    memoryLimit: 10,
    profileSubjectKeys: [],
    stateKey: "state-1",
    historyRange: { limit: 0 },
    timeText: "12月15日",
    tools: [],
  });
  assert.deepEqual(
    prompt.blocks.memory.items.map((item) => item.memoryId),
    ["mem-good", "mem-self", "mem-legacy"],
  );
});
