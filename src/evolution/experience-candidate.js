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
  if (applicability !== undefined && !plain(applicability)) {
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

export function isApplicableExperience(candidate, { scope, owner = null, context = {} } = {}) {
  if (!plain(candidate)) return false;
  if (scope && candidate.scope !== scope) return false;
  if (owner && candidate.owner !== owner && candidate.owner !== "relationship") return false;
  const rule = candidate.applicability;
  if (!rule) return true;
  if (Array.isArray(rule.scopes) && scope && !rule.scopes.includes(scope)) return false;
  if (Array.isArray(rule.owners) && owner && !rule.owners.includes(owner)) return false;
  if (Array.isArray(rule.contextKeys)) {
    return rule.contextKeys.every((key) => Object.hasOwn(context, key));
  }
  return true;
}
