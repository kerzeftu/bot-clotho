/**
 * PersonaStudio 的轻量审阅核心：同一轮固定人格快照，返回可序列化诊断，
 * 并为需要重新生成的调用提供严格有界的重试环。这里不调用模型、不写库，
 * 因而可以安全地复用于控制台预览和运行时审阅。
 */

const DEFAULT_MAX_DRAFT_CHARS = 12_000;
export const DEFAULT_MAX_REGENERATIONS = 2;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function diagnostic(code, severity, message, field = null) {
  return Object.freeze({ code, severity, message, ...(field ? { field } : {}) });
}

/**
 * Build a stable review input. `personaSnapshot` is deliberately kept by
 * reference: generation and review must observe the exact same snapshot.
 */
export function createReviewContext({ personaSnapshot, draftText, maxDraftChars = DEFAULT_MAX_DRAFT_CHARS } = {}) {
  if (!isRecord(personaSnapshot)) throw new TypeError("personaSnapshot 必须是普通对象");
  if (!Object.isFrozen(personaSnapshot)) throw new TypeError("personaSnapshot 必须是冻结快照");
  if (typeof draftText !== "string") throw new TypeError("draftText 必须是字符串");
  if (!Number.isSafeInteger(maxDraftChars) || maxDraftChars < 1) {
    throw new TypeError("maxDraftChars 必须是正整数");
  }
  return Object.freeze({ personaSnapshot, draftText, maxDraftChars, attempt: 0 });
}

/**
 * Deterministic, structured diagnostics. No text is rewritten and no
 * permission/tool fields are inferred from a persona package.
 */
export function buildReviewDiagnostics(context) {
  if (!isRecord(context) || !isRecord(context.personaSnapshot)) {
    throw new TypeError("review context 无效");
  }
  const diagnostics = [];
  const snapshot = context.personaSnapshot;
  const draft = typeof context.draftText === "string" ? context.draftText : "";
  const limit = Number.isSafeInteger(context.maxDraftChars) ? context.maxDraftChars : DEFAULT_MAX_DRAFT_CHARS;
  if (typeof snapshot.personaId !== "string" || !snapshot.personaId.trim()) {
    diagnostics.push(diagnostic("snapshot.persona_id_missing", "error", "人格快照缺少 personaId", "personaId"));
  }
  if (!Number.isSafeInteger(snapshot.packageRev) || snapshot.packageRev < 1) {
    diagnostics.push(diagnostic("snapshot.package_rev_invalid", "error", "人格快照 packageRev 无效", "packageRev"));
  }
  if (!draft.trim()) diagnostics.push(diagnostic("draft.empty", "error", "草稿不能为空", "draftText"));
  if (draft.length > limit) diagnostics.push(diagnostic("draft.too_long", "error", `草稿超过 ${limit} 字符上限`, "draftText"));
  if (snapshot.systemPrompt !== undefined && typeof snapshot.systemPrompt !== "string") {
    diagnostics.push(diagnostic("snapshot.system_prompt_invalid", "warning", "systemPrompt 不是字符串", "systemPrompt"));
  }
  const errors = diagnostics.filter((item) => item.severity === "error").length;
  return Object.freeze({
    valid: errors === 0,
    errorCount: errors,
    warningCount: diagnostics.length - errors,
    diagnostics: Object.freeze(diagnostics),
  });
}

/**
 * Call `generate` at most maxAttempts times. Every invocation receives the
 * same frozen persona snapshot; invalid output is reported, never looped.
 */
export async function boundedRegenerate({ context, generate, validate = (value) => typeof value === "string" && value.trim() !== "", maxAttempts = DEFAULT_MAX_REGENERATIONS } = {}) {
  if (!isRecord(context) || !Object.isFrozen(context.personaSnapshot)) throw new TypeError("context 必须来自 createReviewContext");
  if (typeof generate !== "function") throw new TypeError("generate 必须是函数");
  if (typeof validate !== "function") throw new TypeError("validate 必须是函数");
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > DEFAULT_MAX_REGENERATIONS) {
    throw new TypeError(`maxAttempts 必须是 1..${DEFAULT_MAX_REGENERATIONS}`);
  }
  let last = context.draftText;
  const attempts = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const value = await generate({ personaSnapshot: context.personaSnapshot, draftText: last, attempt });
    const accepted = Boolean(validate(value));
    attempts.push(Object.freeze({ attempt, accepted }));
    if (accepted) return Object.freeze({ ok: true, value, attempts: Object.freeze(attempts) });
    last = typeof value === "string" ? value : last;
  }
  return Object.freeze({ ok: false, value: last, attempts: Object.freeze(attempts), diagnostics: Object.freeze([diagnostic("regeneration.exhausted", "error", `已达到最多 ${maxAttempts} 次生成尝试`)]) });
}
