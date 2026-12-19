// 自进化经验写入/召回集成测试：使用临时 SQLite、SourceService 与真实
// MemoryService，确认 adapter 的候选能在现有记忆权威中落为 confirmed 经验，
// 并由 ContextBuilder 按可信 persona/route/owner 作用域召回。不触碰真实数据。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteStorage } from "../src/storage/sqlite.js";
import { SourceService, sourceKey } from "../src/sources/service.js";
import { MemoryService } from "../src/memory/service.js";
import { routeKey } from "../src/core/keys.js";
import { defaultConfig } from "../src/config.js";
import { ContextBuilder, createLegacyContextSnapshot } from "../src/context-builder/index.js";
import { experienceScopeKey } from "../src/evolution/experience-candidate.js";
import {
  createExperienceMemoryAdapter,
  experienceMetadataFromProposal,
  experienceSourceSnapshotFromProposal,
} from "../src/evolution/experience-memory-adapter.js";
import { candidateFromConfirmedProposal } from "../src/hub/learning-commit.js";

const NOW = Date.UTC(2026, 11, 19, 0, 0, 0);

test("experience adapter writes confirmed memory and ContextBuilder recalls only applicable scope", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "clotho-experience-"));
  const storage = new SqliteStorage(dir);
  await storage.init();
  const sources = new SourceService(storage, {
    journalPath: path.join(dir, "revocations.jsonl"),
    now: () => NOW,
  });
  const memoryService = new MemoryService({ storage, sources, now: () => NOW });
  t.after(async () => {
    try {
      await storage.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const personaId = "persona-xi";
  const route = {
    platform: "qq",
    namespace: "clotho",
    botAccountId: "bot-1",
    conversationType: "private",
    conversationId: "10001",
  };
  const routeId = routeKey(route);
  const identityId = "person-1";
  const audience = { kind: "private", routeIds: [routeId] };
  const access = Object.freeze({
    personaId,
    routeId,
    route,
    actor: Object.freeze({ identityId, refs: Object.freeze([]) }),
    purpose: "chat",
    identityVersion: 1,
    permissionVersion: 1,
    writeAllowed: true,
    readOnly: false,
    sharedRouteIds: Object.freeze([]),
  });
  const messageKey = sourceKey({ routeId, platformMessageId: "msg-1" });
  const observed = await sources.observe({
    key: messageKey,
    eventId: null,
    routeId,
    audience,
  });
  assert.equal(observed.ok, true, JSON.stringify(observed));

  const resolvedPersona = {
    personaId,
    personaSource: "legacy-global",
    bindingRev: null,
    packageRev: null,
    bindingActive: true,
  };
  const readGate = {
    access: async ({ event, fact, purpose, persona }) => {
      assert.equal(event.fact.route.conversationId, "10001");
      assert.equal(fact.senderId, "qq-user-1");
      assert.equal(purpose, "memory");
      assert.equal(persona.snapshot, resolvedPersona);
      return Object.freeze({
        ...access,
        purpose: "memory",
        writeAllowed: true,
        persona,
      });
    },
    snapshotIsCurrent: async (snapshot) =>
      snapshot?.sources?.some((entry) => entry.key === messageKey && entry.version === observed.value.version) === true,
  };
  const adapter = createExperienceMemoryAdapter({
    memoryService,
    readGate,
    resolvePersona: async ({ personaId: requested, routeId: requestedRouteId }) =>
      requested === personaId && requestedRouteId === routeId ? resolvedPersona : null,
  });

  const proposal = {
    action: "add",
    type: "experience",
    ownerKind: "user",
    key: "experience/user-1/tired",
    content: "用户疲劳时更适合简短回复",
    value: "用户疲劳时更适合简短回复",
    sourceRefs: [{ id: "s1", sourceKey: messageKey, sourceVersion: observed.value.version }],
  };
  const slice = {
    personaId,
    routeId,
    members: [
      {
        speakerId: "qq-user-1",
        sourceKey: messageKey,
        sourceVersion: observed.value.version,
      },
    ],
  };
  const experience = experienceMetadataFromProposal({ proposal, slice });
  assert.equal(experience.actorSpeakerId, "qq-user-1");
  const candidate = candidateFromConfirmedProposal({
    proposal,
    jobKey: "job-1",
    scopeKey: "scope-1",
    authority: "memory",
    opId: "op-experience-add-1",
    sourceSnapshot: experienceSourceSnapshotFromProposal(proposal),
    experience,
  });

  const preview = await adapter.preview(candidate);
  assert.equal(preview.ok, true, JSON.stringify(preview));
  assert.equal(preview.currentVersion, null);
  const applied = await adapter.apply(candidate);
  assert.equal(applied.ok, true, JSON.stringify(applied));
  assert.equal(applied.value.outcome, "applied");

  const storedScope = experienceScopeKey({
    personaId,
    routeId,
    owner: "user",
    ownerRef: identityId,
  });
  const read = await memoryService.read(access, {
    keys: [proposal.key],
    includeCandidate: false,
    limit: 10,
  });
  assert.equal(read.partial, false);
  assert.equal(read.items.length, 1);
  const stored = read.items[0];
  assert.equal(stored.status, "confirmed");
  assert.equal(stored.type, "experience");
  assert.equal(stored.content, "用户疲劳时更适合简短回复");
  assert.equal(stored.ownerKey, `user:${identityId}`);
  assert.equal(stored.experienceCandidate.owner, "user");
  assert.equal(stored.experienceCandidate.scope, storedScope);
  assert.equal(stored.experienceCandidate.applicability, null);

  const event = {
    id: "evt-1",
    channel: "qq",
    scope: "private",
    userId: identityId,
    conversationId: "10001",
    text: "今天很累",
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
  assert.equal(snapshotResult.ok, true, JSON.stringify(snapshotResult));
  const builder = new ContextBuilder({
    memoryService,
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
    now: () => NOW,
  });
  const prompt = await builder.build(snapshotResult.snapshot, {
    event,
    config: structuredClone(defaultConfig),
    conversationKey: "conv-1",
    systemPrompt: "你是汐。",
    memoryKeys: [proposal.key],
    memoryLimit: 10,
    profileSubjectKeys: [],
    stateKey: "state-1",
    historyRange: { limit: 0 },
    timeText: "12月19日",
    tools: [],
  });
  assert.deepEqual(
    prompt.blocks.memory.items.map((item) => item.memoryId),
    [stored.memoryId],
  );
  assert.match(prompt.blocks.memory.text, /用户疲劳时更适合简短回复/);

  const otherAccess = {
    ...access,
    actor: { identityId: "person-2", refs: [] },
  };
  const otherRead = await memoryService.read(otherAccess, {
    keys: [proposal.key],
    includeCandidate: false,
    limit: 10,
  });
  assert.equal(otherRead.items.length, 0);
});
