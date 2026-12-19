const KINDS = new Set(["fact", "inference", "experience", "proposal"]);
const OWNERS = new Set(["self", "user", "group", "relationship"]);

function nonEmpty(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function plain(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function normalizeExperienceCandidate(input) {
  if (!plain(input)) throw new TypeError("experience candidate must be an object");
  const kind = nonEmpty(input.kind);
  const owner = nonEmpty(input.owner);
  const scope = nonEmpty(input.scope ?? input.scopeKey);
  const evidence = input.evidence;
  const applicability = input.applicability;
  if (!KINDS.has(kind)) throw new TypeError("experience candidate kind is invalid");
  if (!OWNERS.has(owner)) throw new TypeError("experience candidate owner is invalid");
  if (!scope) throw new TypeError("experience candidate scope is required");
  if (!plain(evidence) && !Array.isArray(evidence)) {
    throw new TypeError("experience candidate evidence is required");
  }
  if (applicability !== undefined && applicability !== null && !plain(applicability)) {
    throw new TypeError("experience candidate applicability must be an object");
  }
  const sourceVersions = plain(input.sourceVersions) ? Object.fromEntries(
    Object.entries(input.sourceVersions).filter(([key, version]) =>
      nonEmpty(key) && Number.isSafeInteger(version) && version >= 0,
    ),
  ) : {};
  return Object.freeze({
    kind,
    owner,
    scope,
    evidence,
    applicability: applicability ? { ...applicability } : null,
    sourceVersions,
    confidence: Number.isFinite(input.confidence) ? Math.min(1, Math.max(0, input.confidence)) : null,
    status: nonEmpty(input.status) ?? "candidate",
    content: input.content ?? input.text ?? null,
  });
}

// 经验作用域由服务端从可信上下文推导；模型自由给出的 scope 只能作为候选内容，
// 不能在这里被当成授权依据。关系级经验目前缺少稳定的关系键，先 fail-closed。
export function experienceScopeKey({ personaId, routeId, owner, ownerRef = null } = {}) {
  const persona = nonEmpty(personaId);
  const route = nonEmpty(routeId);
  const ownerKind = nonEmpty(owner);
  if (!persona || !route || !OWNERS.has(ownerKind)) return null;
  if (ownerKind === "relationship") return null;
  let ref = nonEmpty(ownerRef);
  if (ownerKind === "user") {
    if (!ref) return null;
  } else if (ownerKind === "group") {
    ref = ref ?? route;
    if (ref !== route) return null;
  } else {
    ref = null;
  }
  return JSON.stringify([persona, route, ownerKind, ref]);
}

export function isApplicableExperience(candidate, { scope, owner = null, context = {} } = {}) {
  if (!plain(candidate)) return false;
  const currentScope = nonEmpty(scope);
  if (!currentScope || candidate.scope !== currentScope) return false;
  const currentOwner = nonEmpty(owner);
  if (currentOwner && candidate.owner !== currentOwner) return false;
  const rule = candidate.applicability;
  if (!rule) return true;
  if (Array.isArray(rule.scopes) && !rule.scopes.includes(currentScope)) return false;
  if (Array.isArray(rule.owners)) {
    if (!currentOwner || !rule.owners.includes(currentOwner) || !rule.owners.includes(candidate.owner)) {
      return false;
    }
  }
  if (Array.isArray(rule.contextKeys)) {
    return rule.contextKeys.every((key) => typeof key === "string" && Object.hasOwn(context, key));
  }
  return true;
}
