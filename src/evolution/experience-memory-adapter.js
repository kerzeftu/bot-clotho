// 有范围经验的唯一持久化适配器：把经过 BackgroundLearning 校验的
// experience 候选转成 MemoryService 高层写入，并复用 ReadGate 重建可信访问。
// 不新建存储表；任何授权、来源或归属无法确认时都按 fail-closed 跳过。
import { routeKey } from "../core/keys.js";
import {
  experienceScopeKey,
  isApplicableExperience,
  normalizeExperienceCandidate,
} from "./experience-candidate.js";

const ACTIONS = new Set(["add", "revise", "withdraw"]);
const OWNERS = new Set(["self", "user", "group"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function uniqueStrings(values) {
  return [...new Set(values.filter((value) => typeof value === "string" && value))];
}

function routeFromId(routeId) {
  if (typeof routeId !== "string" || !routeId) return null;
  try {
    const tuple = JSON.parse(routeId);
    if (
      !Array.isArray(tuple) ||
      tuple.length !== 5 ||
      tuple.some((value) => typeof value !== "string" || !value)
    ) {
      return null;
    }
    const [platform, namespace, botAccountId, conversationType, conversationId] = tuple;
    if (platform === "local") return null;
    const route = { platform, namespace, botAccountId, conversationType, conversationId };
    return routeKey(route) === routeId ? route : null;
  } catch {
    return null;
  }
}

/** PersonaRuntime 解析结果 -> AccessContext 所需的人格包装。 */
export function personaWrapperFromResolved(resolved) {
  if (!isRecord(resolved) || !nonEmpty(resolved.personaId)) return null;
  const personaSource = resolved.personaSource;
  if (personaSource !== "account-binding" && personaSource !== "legacy-global") {
    return null;
  }
  const bindingRev = resolved.bindingRev ?? null;
  const packageRev = resolved.packageRev ?? null;
  if (personaSource === "account-binding") {
    if (!Number.isSafeInteger(bindingRev) || bindingRev < 1) return null;
    if (!Number.isSafeInteger(packageRev) || packageRev < 1) return null;
  } else if (bindingRev !== null) {
    return null;
  }
  if (packageRev !== null && (!Number.isSafeInteger(packageRev) || packageRev < 1)) {
    return null;
  }
  if (typeof resolved.bindingActive !== "boolean") return null;
  return {
    personaId: resolved.personaId,
    personaSource,
    bindingRev,
    packageRev,
    bindingActive: resolved.bindingActive,
    snapshot: resolved,
  };
}

/** 经验候选的元数据由服务端根据已校验 proposal 与 slice 来源构造。 */
export function experienceMetadataFromProposal({ proposal, slice } = {}) {
  if (!isRecord(proposal) || proposal.type !== "experience") return null;
  const members = Array.isArray(slice?.members) ? slice.members : [];
  const refs = Array.isArray(proposal.sourceRefs) ? proposal.sourceRefs : [];
  const cited = [];
  const seen = new Set();
  for (const ref of refs) {
    let index = -1;
    const match = /^s(\d+)$/.exec(typeof ref?.id === "string" ? ref.id : "");
    if (match) index = Number(match[1]) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= members.length) {
      index = members.findIndex(
        (member) =>
          member?.sourceKey === ref?.sourceKey &&
          (ref?.sourceVersion === undefined || member?.sourceVersion === ref.sourceVersion),
      );
    }
    if (index >= 0 && !seen.has(index)) {
      seen.add(index);
      cited.push(members[index]);
    }
  }
  const sourceSpeakers = uniqueStrings(
    cited.map((member) => nonEmpty(member?.speakerId) ?? nonEmpty(member?.speakerLinkId)),
  );
  const ownerKind = nonEmpty(proposal.ownerKind) ?? "self";
  const fallbackSpeaker =
    nonEmpty(members[0]?.speakerId) ?? nonEmpty(members[0]?.speakerLinkId) ?? null;
  const actorSpeakerId =
    ownerKind === "user"
      ? (sourceSpeakers.length === 1 ? sourceSpeakers[0] : null)
      : (sourceSpeakers[0] ?? fallbackSpeaker);
  return {
    personaId: nonEmpty(slice?.personaId),
    routeId: nonEmpty(slice?.routeId),
    ownerKind: OWNERS.has(ownerKind) ? ownerKind : null,
    actorSpeakerId,
  };
}

/** 只从已验证的来源引用构造 MemoryService 可核对的版本快照。 */
export function experienceSourceSnapshotFromProposal(proposal) {
  if (!isRecord(proposal) || !Array.isArray(proposal.sourceRefs)) return null;
  const versions = new Map();
  for (const ref of proposal.sourceRefs) {
    const key = nonEmpty(ref?.sourceKey);
    const version = ref?.sourceVersion;
    if (!key || !Number.isSafeInteger(version) || version < 0) return null;
    versions.set(key, Math.max(versions.get(key) ?? 0, version));
  }
  if (versions.size === 0) return null;
  return {
    sources: [...versions.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, version]) => ({ key, version })),
  };
}

async function resolveExperienceAccess({
  personaId,
  routeId,
  actorSpeakerId,
  readGate,
  resolvePersona,
}) {
  const persona = nonEmpty(personaId);
  const route = routeFromId(routeId);
  const speaker = nonEmpty(actorSpeakerId);
  if (!persona || !route || !speaker) return null;
  if (!readGate || typeof readGate.access !== "function") return null;
  if (typeof resolvePersona !== "function") return null;
  let resolved;
  try {
    resolved = await resolvePersona({ personaId: persona, routeId });
  } catch {
    return null;
  }
  const wrapper = personaWrapperFromResolved(resolved);
  if (!wrapper || wrapper.personaId !== persona) return null;
  const fact = { route, senderId: speaker };
  let access;
  try {
    access = await readGate.access({
      event: { fact },
      fact,
      purpose: "memory",
      persona: wrapper,
    });
  } catch {
    return null;
  }
  if (!access || access.routeId !== routeId) return null;
  if (access.persona?.personaId && access.persona.personaId !== persona) return null;
  return { access, persona: wrapper, route };
}

function ownerKeyFor(access, ownerKind) {
  if (ownerKind === "self") return "self";
  if (ownerKind === "user") {
    const actor = nonEmpty(access?.actor?.identityId);
    return actor ? `user:${actor}` : null;
  }
  if (ownerKind === "group") {
    const route = access?.route;
    if (route?.conversationType !== "group" || !nonEmpty(route?.conversationId)) return null;
    return `group:${route.conversationId}`;
  }
  return null;
}

function audienceFor(ownerKind, routeId) {
  return ownerKind === "group"
    ? { kind: "group", routeId }
    : { kind: "private", routeIds: [routeId] };
}

function snapshotKeys(snapshot) {
  if (!isRecord(snapshot) || !Array.isArray(snapshot.sources)) return null;
  const versions = new Map();
  for (const entry of snapshot.sources) {
    const key = nonEmpty(entry?.key ?? entry?.sourceKey);
    const version = entry?.version ?? entry?.sourceVersion;
    if (!key || !Number.isSafeInteger(version) || version < 0) return null;
    versions.set(key, Math.max(versions.get(key) ?? 0, version));
  }
  if (versions.size === 0) return null;
  return versions;
}

function experienceAccessUnavailable() {
  return { ok: false, reason: "access_unavailable" };
}

export function createExperienceMemoryAdapter({
  memoryService,
  readGate,
  resolvePersona,
  logger = null,
} = {}) {
  if (!memoryService || typeof memoryService.read !== "function" || typeof memoryService.apply !== "function") {
    throw new TypeError("experience adapter 需要 MemoryService");
  }
  if (!readGate || typeof readGate.access !== "function") {
    throw new TypeError("experience adapter 需要 ReadGate");
  }
  if (typeof resolvePersona !== "function") {
    throw new TypeError("experience adapter 需要人格解析函数");
  }

  async function prepare(candidate) {
    if (!isRecord(candidate) || candidate.authority !== "memory") {
      return { ok: false, reason: "unsupported_authority" };
    }
    const payload = isRecord(candidate.payload) ? candidate.payload : null;
    const meta = isRecord(payload?.experience) ? payload.experience : null;
    if (!payload || payload.type !== "experience" || !meta) {
      return { ok: false, reason: "unsupported_candidate" };
    }
    const action = String(candidate.action ?? "").toLowerCase();
    const ownerKind = nonEmpty(meta.ownerKind) ?? "self";
    if (!ACTIONS.has(action) || !OWNERS.has(ownerKind)) {
      return { ok: false, reason: "unsupported_candidate" };
    }
    const auth = await resolveExperienceAccess({
      personaId: meta.personaId,
      routeId: meta.routeId,
      actorSpeakerId: meta.actorSpeakerId,
      readGate,
      resolvePersona,
    });
    if (!auth) return experienceAccessUnavailable();
    const { access } = auth;
    const ownerKey = ownerKeyFor(access, ownerKind);
    const personaId = nonEmpty(access.persona?.personaId ?? access.personaId);
    const routeId = access.routeId;
    const ownerRef = ownerKind === "user" ? nonEmpty(access.actor?.identityId) : null;
    const scope = experienceScopeKey({
      personaId,
      routeId,
      owner: ownerKind,
      ownerRef,
    });
    if (!ownerKey || !scope) return { ok: false, reason: "scope_unavailable" };

    const sourceSnapshot = isRecord(candidate.sourceSnapshot) ? candidate.sourceSnapshot : null;
    const versions = snapshotKeys(sourceSnapshot);
    if (!versions) return { ok: false, reason: "source_invalid" };
    if (typeof readGate.snapshotIsCurrent !== "function") {
      return { ok: false, reason: "source_invalid" };
    }
    let current = false;
    try {
      current = await readGate.snapshotIsCurrent(sourceSnapshot);
    } catch {
      current = false;
    }
    if (current !== true) return { ok: false, reason: "source_invalid" };
    const evidenceRefs = Array.isArray(candidate.evidenceRefs)
      ? candidate.evidenceRefs
          .map((entry) => ({
            key: nonEmpty(entry?.key ?? entry?.sourceKey),
            version: entry?.version ?? entry?.sourceVersion,
          }))
          .filter((entry) => entry.key && Number.isSafeInteger(entry.version))
      : [];
    if (!evidenceRefs.length || evidenceRefs.some((entry) => !versions.has(entry.key))) {
      return { ok: false, reason: "evidence_invalid" };
    }

    const content = nonEmpty(meta.content ?? payload.value ?? payload.content);
    if (action !== "withdraw" && !content) {
      return { ok: false, reason: "content_missing" };
    }
    const targetId = nonEmpty(payload.target ?? meta.target);
    if ((action === "revise" || action === "withdraw") && !targetId) {
      return { ok: false, reason: "target_missing" };
    }
    const keys = uniqueStrings(evidenceRefs.map((entry) => entry.key));
    const read = await memoryService.read(access, {
      keys: null,
      includeCandidate: true,
      limit: null,
    });
    if (read?.partial === true || !Array.isArray(read?.items)) {
      return { ok: false, reason: "read_partial" };
    }
    const experiences = read.items.filter(
      (item) => isRecord(item?.experienceCandidate),
    );
    const matchesScope = (item) => {
      const exp = item?.experienceCandidate;
      return (
        item?.ownerKey === ownerKey &&
        exp?.owner === ownerKind &&
        exp?.scope === scope
      );
    };

    if (action === "add") {
      const key = nonEmpty(meta.key ?? payload.key);
      if (!key) return { ok: false, reason: "key_missing" };
      if (experiences.some((item) => item.key === key && matchesScope(item))) {
        return { ok: false, reason: "duplicate_experience" };
      }
      const experienceCandidate = normalizeExperienceCandidate({
        kind: "experience",
        owner: ownerKind,
        scope,
        evidence: evidenceRefs,
        ...(payload.applicability ? { applicability: payload.applicability } : {}),
        sourceVersions: Object.fromEntries(versions),
        confidence: payload.confidence ?? null,
        content,
      });
      return {
        ok: true,
        action,
        access,
        key,
        ownerKey,
        ownerKind,
        scope,
        personaId,
        routeId,
        audience: audienceFor(ownerKind, routeId),
        content,
        evidenceRefs,
        sourceSnapshot,
        experienceCandidate,
        target: null,
        currentVersion: null,
      };
    }

    const target = experiences.find((item) => item.memoryId === targetId);
    if (!target) return { ok: false, reason: "target_not_found" };
    if (!matchesScope(target)) return { ok: false, reason: "scope_mismatch" };
    const applicability =
      payload.applicability ?? target.experienceCandidate.applicability ?? null;
    const experienceCandidate = normalizeExperienceCandidate({
      kind: "experience",
      owner: ownerKind,
      scope,
      evidence: evidenceRefs,
      ...(applicability ? { applicability } : {}),
      sourceVersions: Object.fromEntries(versions),
      confidence: payload.confidence ?? target.experienceCandidate.confidence ?? null,
      content: content ?? target.content ?? "",
    });
    return {
      ok: true,
      action,
      access,
      key: target.key,
      ownerKey,
      ownerKind,
      scope,
      personaId,
      routeId,
      audience: target.audience ?? audienceFor(ownerKind, routeId),
      content: content ?? null,
      evidenceRefs,
      sourceSnapshot,
      experienceCandidate,
      target: {
        memoryId: target.memoryId,
        revision: target.revision,
        key: target.key,
      },
      currentVersion: target.revision,
    };
  }

  function failure(reason) {
    const code =
      reason === "access_unavailable" || reason === "scope_unavailable" || reason === "scope_mismatch"
        ? "PERMISSION_DENIED"
        : (reason === "source_invalid" || reason === "evidence_invalid" || reason === "read_partial"
            ? "STALE_SOURCE"
            : (reason === "duplicate_experience" || reason === "target_not_found"
                ? "CONFLICT"
                : "INVALID_CANDIDATE"));
    return { ok: false, code, reason, message: reason };
  }

  function resultFromMemory(result, fallbackId = null) {
    if (!isRecord(result)) return { ok: false, code: "UNKNOWN", message: "memory result missing" };
    if (result.status === "applied") {
      return {
        ok: true,
        value: {
          outcome: result.duplicate ? "duplicate" : "applied",
          version: result.version ?? result.revision ?? null,
          receiptId: result.memoryId ?? fallbackId ?? null,
          ...(result.duplicate ? { receipt: { id: result.memoryId ?? fallbackId ?? null } } : {}),
        },
      };
    }
    if (result.status === "conflict") {
      return { ok: false, code: "CONFLICT", reason: "conflict", message: result.reason ?? "conflict" };
    }
    if (result.status === "rejected") {
      const reason = result.reason ?? "rejected";
      const code =
        reason === "read_denied"
          ? "PERMISSION_DENIED"
          : (reason === "source_invalid"
              ? "STALE_SOURCE"
              : (reason === "not_found" || reason === "idempotency_conflict"
                  ? "CONFLICT"
                  : (reason === "invalid_request" ? "INVALID_CANDIDATE" : "UNKNOWN")));
      return { ok: false, code, reason, message: reason };
    }
    return { ok: false, code: "UNKNOWN", reason: result.status ?? "unknown", message: result.reason ?? "unknown" };
  }

  return {
    async preview(candidate) {
      try {
        const prepared = await prepare(candidate);
        if (!prepared.ok) return { ok: false, reason: prepared.reason };
        return {
          ok: true,
          currentVersion: prepared.currentVersion,
          diff: {
            action: prepared.action,
            ownerKey: prepared.ownerKey,
            scope: prepared.scope,
            memoryId: prepared.target?.memoryId ?? null,
            key: prepared.key,
          },
        };
      } catch (error) {
        logger?.warn?.("experience preview failed", { message: error?.message });
        return { ok: false, reason: "preview_failed" };
      }
    },

    async apply(candidate) {
      try {
        const prepared = await prepare(candidate);
        if (!prepared.ok) return failure(prepared.reason);
        if (prepared.action === "withdraw") {
          const result = await memoryService.forget(prepared.access, {
            opId: candidate.opId,
            memoryId: prepared.target.memoryId,
            reason: "withdrawn",
            expectedRev: candidate.expectedVersion ?? prepared.target.revision,
          });
          return resultFromMemory(
            result,
            prepared.target.memoryId,
          );
        }
        const input = {
          opId: candidate.opId,
          key: prepared.key,
          memory: {
            content: prepared.content,
            ownerKey: prepared.ownerKey,
            audience: prepared.audience,
            type: "experience",
            experienceCandidate: prepared.experienceCandidate,
            ...(candidate.payload?.importance !== undefined && candidate.payload?.importance !== null
              ? { importance: candidate.payload.importance }
              : {}),
          },
          evidence: prepared.evidenceRefs,
          sourceSnapshot: prepared.sourceSnapshot,
          ...(prepared.action === "revise"
            ? {
                memoryId: prepared.target.memoryId,
                expectedRev: candidate.expectedVersion ?? prepared.target.revision,
              }
            : {}),
        };
        const result = await memoryService.apply(prepared.access, input);
        return resultFromMemory(result, prepared.target?.memoryId ?? null);
      } catch (error) {
        logger?.warn?.("experience apply failed", { message: error?.message });
        return { ok: false, code: "UNKNOWN", message: String(error?.message ?? error) };
      }
    },
  };
}

export function createExperienceContextProvider({
  memoryService,
  readGate,
  resolvePersona,
  maxItems = 5,
  logger = null,
} = {}) {
  if (!memoryService || typeof memoryService.read !== "function") {
    throw new TypeError("experience context provider 需要 MemoryService");
  }
  const limit = Number.isSafeInteger(maxItems) && maxItems > 0 ? maxItems : 5;
  return async function experienceContextProvider({ slice } = {}) {
    try {
      const personaId = nonEmpty(slice?.personaId);
      const routeId = nonEmpty(slice?.routeId);
      const members = Array.isArray(slice?.members) ? slice.members : [];
      const speakers = uniqueStrings(
        members.map(
          (member) => nonEmpty(member?.speakerId) ?? nonEmpty(member?.speakerLinkId),
        ),
      );
      if (!personaId || !routeId || speakers.length === 0) return [];
      const result = [];
      const seen = new Set();
      for (const actorSpeakerId of speakers) {
        const auth = await resolveExperienceAccess({
          personaId,
          routeId,
          actorSpeakerId,
          readGate,
          resolvePersona,
        });
        if (!auth) continue;
        const { access } = auth;
        const read = await memoryService.read(access, {
          keys: null,
          includeCandidate: false,
          limit: null,
        });
        if (read?.partial === true || !Array.isArray(read?.items)) return [];
        const identityId = nonEmpty(access.actor?.identityId);
        for (const item of read.items) {
          if (seen.has(item?.memoryId)) continue;
          if (item?.status !== "confirmed" || !isRecord(item.experienceCandidate)) continue;
          const exp = item.experienceCandidate;
          if (!OWNERS.has(exp.owner)) continue;
          const ownerRef = exp.owner === "user" ? identityId : null;
          const scope = experienceScopeKey({
            personaId,
            routeId,
            owner: exp.owner,
            ownerRef,
          });
          if (!isApplicableExperience(exp, { scope, owner: exp.owner, context: {} })) continue;
          seen.add(item.memoryId);
          result.push({
            memoryId: item.memoryId,
            revision: item.revision,
            ownerKey: item.ownerKey,
            speakerId: item.ownerKey ?? "unknown",
            sourceKey: "memory",
            text: `[经验/${exp.owner}] ${String(item.content ?? "")}`,
          });
          if (result.length >= limit) return result;
        }
      }
      return result;
    } catch (error) {
      logger?.warn?.("experience context provider failed", { message: error?.message });
      return [];
    }
  };
}
