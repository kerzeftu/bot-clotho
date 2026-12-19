import test from "node:test";
import assert from "node:assert/strict";
import { routeKey } from "../src/core/keys.js";
import {
  experienceScopeKey,
  normalizeExperienceCandidate,
} from "../src/evolution/experience-candidate.js";
import {
  createExperienceContextProvider,
  createExperienceMemoryAdapter,
  experienceMetadataFromProposal,
  experienceSourceSnapshotFromProposal,
} from "../src/evolution/experience-memory-adapter.js";
import { validateProposal } from "../src/learning/attention-service.js";
import { candidateFromConfirmedProposal } from "../src/hub/learning-commit.js";

const route = {
  platform: "qq",
  namespace: "official",
  botAccountId: "bot-1",
  conversationType: "private",
  conversationId: "user-1",
};
const routeId = routeKey(route);
const resolvedPersona = {
  personaId: "persona-1",
  personaSource: "account-binding",
  bindingRev: 2,
  packageRev: 3,
  bindingActive: true,
  snapshot: { persona: { personaId: "persona-1" } },
};

function fixture(existing = []) {
  const calls = { apply: [], forget: [], read: [] };
  const readGate = {
    access: async ({ persona }) => ({
      route,
      routeId,
      persona,
      actor: { identityId: "id-1" },
      purpose: "memory",
      identityVersion: 1,
      permissionVersion: 1,
      writeAllowed: true,
      readOnly: false,
    }),
    snapshotIsCurrent: async () => true,
  };
  const memoryService = {
    read: async (access, options) => {
      calls.read.push({ access, options });
      return { items: existing, partial: false };
    },
    apply: async (access, input) => {
      calls.apply.push({ access, input });
      return { status: "applied", memoryId: input.memoryId ?? "memory-new", revision: 4, version: 4 };
    },
    forget: async (access, input) => {
      calls.forget.push({ access, input });
      return { status: "applied", removed: true, revision: input.expectedRev ?? 2 };
    },
  };
  const adapter = createExperienceMemoryAdapter({
    memoryService,
    readGate,
    resolvePersona: async ({ personaId, routeId: requestedRouteId }) =>
      personaId === resolvedPersona.personaId && requestedRouteId === routeId
        ? resolvedPersona
        : null,
  });
  return { adapter, calls, memoryService, readGate };
}

function makeProposal(overrides = {}) {
  return {
    action: "add",
    type: "experience",
    ownerKind: "user",
    key: "experience-key",
    content: "用户在疲惫时更适合简短回复",
    value: "用户在疲惫时更适合简短回复",
    sourceRefs: [{ id: "s1", sourceKey: "source-1", sourceVersion: 1 }],
    expectedRev: null,
    confidence: 0.7,
    importance: 7,
    ...overrides,
  };
}

function makeCandidate(overrides = {}, slice = null) {
  const proposal = makeProposal(overrides.proposal);
  const experience = experienceMetadataFromProposal({
    proposal,
    slice: slice ?? { personaId: "persona-1", routeId, members: [{ speakerId: "qq-u1" }] },
  });
  return candidateFromConfirmedProposal({
    proposal,
    jobKey: "job-1",
    scopeKey: "scope-1",
    authority: "memory",
    opId: overrides.opId ?? "op-1",
    expectedVersion: proposal.expectedRev,
    sourceSnapshot: experienceSourceSnapshotFromProposal(proposal),
    experience,
  });
}

test("validateProposal accepts experience owner without field", () => {
  const result = validateProposal(
    {
      action: "add",
      type: "experience",
      owner: "user",
      value: "用户在疲惫时更适合简短回复",
      sources: ["s1"],
    },
    {
      scopeKey: "scope-1",
      sources: [{ id: "s1", sourceKey: "source-1", sourceVersion: 1, text: "用户：我今天很累" }],
    },
  );
  assert.equal(result.valid, true);
  assert.equal(result.proposal.ownerKind, "user");
  assert.equal(result.proposal.field, null);
});

test("experience metadata derives source speaker and version snapshot", () => {
  const slice = {
    personaId: "persona-1",
    routeId,
    members: [{ speakerId: "qq-u1" }, { speakerId: "qq-u2" }],
  };
  const proposal = makeProposal({
    sourceRefs: [
      { id: "s2", sourceKey: "source-2", sourceVersion: 2 },
      { id: "s1", sourceKey: "source-1", sourceVersion: 1 },
    ],
  });
  assert.equal(
    experienceMetadataFromProposal({ proposal, slice }).actorSpeakerId,
    null,
  );
  assert.equal(
    experienceMetadataFromProposal({
      proposal: { ...proposal, ownerKind: "self" },
      slice,
    }).actorSpeakerId,
    "qq-u2",
  );
  assert.deepEqual(experienceSourceSnapshotFromProposal(proposal), {
    sources: [
      { key: "source-1", version: 1 },
      { key: "source-2", version: 2 },
    ],
  });
});

test("experience adapter preview and apply write scoped memory", async () => {
  const { adapter, calls } = fixture();
  const candidate = makeCandidate();
  const preview = await adapter.preview(candidate);
  assert.equal(preview.ok, true);
  assert.equal(preview.currentVersion, null);
  const applied = await adapter.apply(candidate);
  assert.equal(applied.ok, true);
  assert.equal(applied.value.outcome, "applied");
  assert.equal(calls.apply.length, 1);
  const input = calls.apply[0].input;
  const expectedScope = experienceScopeKey({
    personaId: "persona-1",
    routeId,
    owner: "user",
    ownerRef: "id-1",
  });
  assert.equal(input.memory.ownerKey, "user:id-1");
  assert.equal(input.memory.audience.kind, "private");
  assert.equal(input.memory.experienceCandidate.scope, expectedScope);
  assert.equal(input.memory.experienceCandidate.owner, "user");
  assert.equal(input.memory.content, "用户在疲惫时更适合简短回复");
  assert.deepEqual(input.sourceSnapshot, { sources: [{ key: "source-1", version: 1 }] });
});

test("experience adapter revises and withdraws existing scoped target", async () => {
  const scope = experienceScopeKey({
    personaId: "persona-1",
    routeId,
    owner: "user",
    ownerRef: "id-1",
  });
  const existing = {
    memoryId: "memory-1",
    revision: 2,
    key: "experience-key",
    ownerKey: "user:id-1",
    status: "confirmed",
    content: "旧的经验",
    audience: { kind: "private", routeIds: [routeId] },
    experienceCandidate: normalizeExperienceCandidate({
      kind: "experience",
      owner: "user",
      scope,
      evidence: { locators: [{ sourceKey: "source-1", sourceVersion: 1 }] },
      content: "旧的经验",
    }),
  };
  {
    const { adapter, calls } = fixture([existing]);
    const candidate = makeCandidate({
      proposal: {
        action: "revise",
        target: "memory-1",
        expectedRev: 2,
        value: "新的经验",
        content: "新的经验",
      },
      opId: "op-revise",
    });
    const preview = await adapter.preview(candidate);
    assert.equal(preview.ok, true);
    assert.equal(preview.currentVersion, 2);
    const applied = await adapter.apply(candidate);
    assert.equal(applied.ok, true);
    assert.equal(calls.apply.length, 1);
    assert.equal(calls.apply[0].input.memoryId, "memory-1");
    assert.equal(calls.apply[0].input.expectedRev, 2);
    assert.equal(calls.apply[0].input.memory.content, "新的经验");
  }
  {
    const { adapter, calls } = fixture([existing]);
    const candidate = makeCandidate({
      proposal: {
        action: "withdraw",
        target: "memory-1",
        expectedRev: 2,
        value: 123,
        content: "",
      },
      opId: "op-withdraw",
    });
    const applied = await adapter.apply(candidate);
    assert.equal(applied.ok, true);
    assert.equal(calls.forget.length, 1);
    assert.equal(calls.forget[0].input.memoryId, "memory-1");
    assert.equal(calls.forget[0].input.expectedRev, 2);
  }
});

test("experience adapter fails closed on stale source and ambiguous user speaker", async () => {
  const { adapter } = fixture();
  const stale = makeCandidate();
  stale.sourceSnapshot = { sources: [] };
  const stalePreview = await adapter.preview(stale);
  assert.equal(stalePreview.ok, false);
  assert.equal(stalePreview.reason, "source_invalid");

  const ambiguousProposal = makeProposal({
    sourceRefs: [
      { id: "s1", sourceKey: "source-1", sourceVersion: 1 },
      { id: "s2", sourceKey: "source-2", sourceVersion: 2 },
    ],
  });
  const ambiguousSlice = {
    personaId: "persona-1",
    routeId,
    members: [{ speakerId: "qq-u1" }, { speakerId: "qq-u2" }],
  };
  const ambiguous = candidateFromConfirmedProposal({
    proposal: ambiguousProposal,
    jobKey: "job-2",
    scopeKey: "scope-2",
    opId: "op-ambiguous",
    sourceSnapshot: experienceSourceSnapshotFromProposal(ambiguousProposal),
    experience: experienceMetadataFromProposal({ proposal: ambiguousProposal, slice: ambiguousSlice }),
  });
  const ambiguousPreview = await adapter.preview(ambiguous);
  assert.equal(ambiguousPreview.ok, false);
  assert.equal(ambiguousPreview.reason, "access_unavailable");
});

test("experience context provider returns only applicable confirmed experiences", async () => {
  const { readGate, memoryService } = fixture();
  const ownScope = experienceScopeKey({
    personaId: "persona-1",
    routeId,
    owner: "user",
    ownerRef: "id-1",
  });
  const wrongScope = experienceScopeKey({
    personaId: "persona-1",
    routeId,
    owner: "user",
    ownerRef: "id-2",
  });
  const items = [
    {
      memoryId: "memory-1",
      revision: 3,
      ownerKey: "user:id-1",
      status: "confirmed",
      content: "有效的经验",
      experienceCandidate: normalizeExperienceCandidate({
        kind: "experience",
        owner: "user",
        scope: ownScope,
        evidence: {},
      }),
    },
    {
      memoryId: "memory-2",
      revision: 1,
      ownerKey: "user:id-1",
      status: "confirmed",
      content: "错误作用域的经验",
      experienceCandidate: normalizeExperienceCandidate({
        kind: "experience",
        owner: "user",
        scope: wrongScope,
        evidence: {},
      }),
    },
  ];
  memoryService.read = async () => ({ items, partial: false });
  const provider = createExperienceContextProvider({
    memoryService,
    readGate,
    resolvePersona: async () => resolvedPersona,
  });
  const refs = await provider({
    slice: {
      personaId: "persona-1",
      routeId,
      members: [{ speakerId: "qq-u1" }],
    },
  });
  assert.equal(refs.length, 1);
  assert.equal(refs[0].memoryId, "memory-1");
  assert.equal(refs[0].revision, 3);
  assert.equal(refs[0].ownerKey, "user:id-1");
});

test("experience context provider checks every speaker in a group slice", async () => {
  const readGate = {
    access: async ({ persona, fact }) => ({
      route,
      routeId,
      persona,
      actor: { identityId: fact.senderId === "qq-u1" ? "id-1" : "id-2" },
      purpose: "memory",
      identityVersion: 1,
      permissionVersion: 1,
      writeAllowed: true,
      readOnly: false,
    }),
    snapshotIsCurrent: async () => true,
  };
  const scopeFor = (actor) =>
    experienceScopeKey({
      personaId: "persona-1",
      routeId,
      owner: "user",
      ownerRef: actor,
    });
  const itemFor = (id, actor) => ({
    memoryId: `memory-${actor}`,
    revision: 1,
    ownerKey: `user:${actor}`,
    status: "confirmed",
    content: `${actor} 的经验`,
    experienceCandidate: normalizeExperienceCandidate({
      kind: "experience",
      owner: "user",
      scope: scopeFor(actor),
      evidence: {},
    }),
  });
  const memoryService = {
    read: async (access) => {
      const actor = access.actor.identityId;
      return {
        items: [actor === "id-1" ? itemFor("memory-1", "id-1") : itemFor("memory-2", "id-2")],
        partial: false,
      };
    },
  };
  const provider = createExperienceContextProvider({
    memoryService,
    readGate,
    resolvePersona: async () => resolvedPersona,
  });
  const refs = await provider({
    slice: {
      personaId: "persona-1",
      routeId,
      members: [{ speakerId: "qq-u1" }, { speakerId: "qq-u2" }],
    },
  });
  assert.deepEqual(
    refs.map((ref) => ref.memoryId),
    ["memory-id-1", "memory-id-2"],
  );
});
