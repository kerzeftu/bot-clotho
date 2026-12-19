/**
 * 表达策略快照的 gateway 侧白名单读取（阶段 A3）。
 *
 * 表达策略由宿主/人格侧产出，gateway 只消费其中的“投递形态”部分：
 * 是否允许自然分段、最多几段、额外停顿范围。这里不计算人格、不调用模型、
 * 不信任任何透传字段；缺失或非法值回落到旧行为（不分段、无额外停顿）。
 * 标点风格始终 preserve：分段只做边界切片，绝不改写正文。
 *
 * 规范形态（present=false 表示“无投递形态提示”，沿用旧行为）：
 *   { present: true, segmentation: "none"|"natural", maxSegments: 1..8,
 *     pause: { minMs, maxMs } | null, punctuation: "preserve" }
 * 同时兼容嵌套在 strategy.delivery 下的同名字段，以及 pauseMs/segments 等别名。
 */

export const EXPRESSION_STRATEGY_VERSION = 1;
export const MAX_STRATEGY_PAUSE_MS = 1_200;

export const DEFAULT_EXPRESSION_STRATEGY = Object.freeze({
  version: EXPRESSION_STRATEGY_VERSION,
  present: false,
  segmentation: "unset",
  maxSegments: 2,
  pause: null,
  punctuation: "preserve",
  delivery: null,
});

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick(source, keys) {
  for (const key of keys) {
    if (!Object.hasOwn(source, key)) continue;
    const value = source[key];
    if (value === undefined || value === null) continue;
    return { found: true, value };
  }
  return { found: false, value: undefined };
}

function normalizeSegmentation(value) {
  if (typeof value === "boolean") return value ? "natural" : "none";
  if (typeof value === "number") {
    if (value >= 2) return "natural";
    if (value === 0 || value === 1) return "none";
    return "unset";
  }
  if (typeof value !== "string") return "unset";
  const normalized = value.trim().toLowerCase();
  if (
    ["none", "off", "never", "single", "no", "false", "0", "1", "disabled", "flat"].includes(
      normalized,
    )
  ) {
    return "none";
  }
  if (
    [
      "natural",
      "auto",
      "optional",
      "allow",
      "allowed",
      "balanced",
      "sometimes",
      "soft",
      "normal",
      "preferred",
      "prefer",
      "always",
      "multi",
      "true",
      "2",
      "two",
    ].includes(normalized)
  ) {
    return "natural";
  }
  return "unset";
}

function normalizeMaxSegments(value) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (!Number.isFinite(number)) return null;
  const rounded = Math.trunc(number);
  if (rounded < 1 || rounded > 8) return null;
  return rounded;
}

function clampMs(value) {
  if (!Number.isFinite(value)) return null;
  return Math.max(0, Math.min(MAX_STRATEGY_PAUSE_MS, Math.round(value)));
}

const PAUSE_PRESETS = Object.freeze({
  none: { minMs: 0, maxMs: 0 },
  off: { minMs: 0, maxMs: 0 },
  zero: { minMs: 0, maxMs: 0 },
  short: { minMs: 120, maxMs: 360 },
  brief: { minMs: 120, maxMs: 360 },
  natural: { minMs: 180, maxMs: 900 },
  normal: { minMs: 180, maxMs: 900 },
  medium: { minMs: 180, maxMs: 900 },
  long: { minMs: 320, maxMs: 1_200 },
  slow: { minMs: 320, maxMs: 1_200 },
});

function pauseFromRange(minValue, maxValue) {
  const lowClamped = clampMs(Number(minValue));
  const highClamped = clampMs(Number(maxValue));
  if (lowClamped === null && highClamped === null) return null;
  const low = lowClamped ?? highClamped ?? 0;
  const high = highClamped ?? lowClamped ?? 0;
  const minMs = Math.min(low, high);
  const maxMs = Math.max(low, high);
  return maxMs > 0 ? { minMs, maxMs } : null;
}

function normalizePause(value) {
  if (value === false || value === null) return null;
  if (typeof value === "number") {
    const ms = clampMs(value);
    return ms !== null && ms > 0 ? { minMs: ms, maxMs: ms } : null;
  }
  if (typeof value === "string") {
    const key = value.trim().toLowerCase();
    if (Object.hasOwn(PAUSE_PRESETS, key)) {
      const preset = PAUSE_PRESETS[key];
      return preset.maxMs > 0 ? { ...preset } : null;
    }
    if (/^\d+$/u.test(key)) {
      const ms = clampMs(Number(key));
      return ms !== null && ms > 0 ? { minMs: ms, maxMs: ms } : null;
    }
    return null;
  }
  if (!isPlainObject(value)) return null;
  const ms = pick(value, ["ms", "pauseMs", "value"]);
  if (ms.found) {
    const clamped = clampMs(Number(ms.value));
    return clamped !== null && clamped > 0 ? { minMs: clamped, maxMs: clamped } : null;
  }
  const min = pick(value, ["minMs", "min", "lowMs", "low"]);
  const max = pick(value, ["maxMs", "max", "highMs", "high"]);
  if (!min.found && !max.found) return null;
  return pauseFromRange(
    min.found ? Number(min.value) : undefined,
    max.found ? Number(max.value) : undefined,
  );
}

/**
 * @param {unknown} raw 宿主表达策略快照或其中的 delivery 部分
 * @returns {Readonly<{version:number,present:boolean,segmentation:"unset"|"none"|"natural",maxSegments:number,pause:{minMs:number,maxMs:number}|null,punctuation:"preserve"}>}
 */
export function normalizeExpressionStrategy(raw) {
  const base = isPlainObject(raw) ? raw : null;
  if (!base) {
    return DEFAULT_EXPRESSION_STRATEGY;
  }
  const guidance = isPlainObject(base.delivery) && Array.isArray(base.delivery.units)
    ? base.delivery
    : null;
  const delivery = guidance && guidance.units.every((unit) => typeof unit === "string")
    ? Object.freeze({ mode: guidance.mode, units: Object.freeze([...guidance.units]), pause: guidance.pause ?? "none" })
    : null;
  const source = delivery ? { ...base, ...delivery } : base;
  const explicitPresent = typeof base.present === "boolean" ? base.present : null;
  let recognized = 0;

  const segmentationPick = pick(source, [
    "segmentation",
    "segments",
    "split",
    "naturalSegmentation",
    "natural_segmentation",
    "shouldSegment",
  ]);
  let segmentation = "unset";
  if (segmentationPick.found) {
    recognized += 1;
    segmentation = normalizeSegmentation(segmentationPick.value);
  }
  const segmentationProvided = segmentationPick.found;

  let maxSegments = null;
  const maxSegmentsPick = pick(source, [
    "maxSegments",
    "max_segments",
    "maxChunks",
    "max_chunks",
    "segmentCount",
  ]);
  if (maxSegmentsPick.found) {
    recognized += 1;
    maxSegments = normalizeMaxSegments(maxSegmentsPick.value);
  } else if (segmentationProvided && typeof segmentationPick.value === "number") {
    maxSegments = normalizeMaxSegments(segmentationPick.value);
  }
  if (
    maxSegments !== null &&
    segmentation === "unset" &&
    !segmentationProvided
  ) {
    segmentation = maxSegments >= 2 ? "natural" : "none";
  }

  let pause = null;
  const pausePick = pick(source, [
    "pause",
    "pauseMs",
    "pause_ms",
    "segmentPause",
    "pauseRange",
  ]);
  if (pausePick.found) {
    recognized += 1;
    pause = normalizePause(pausePick.value);
  }

  const present = explicitPresent !== null ? explicitPresent : recognized > 0;
  if (!present) return DEFAULT_EXPRESSION_STRATEGY;
  return Object.freeze({
    version: EXPRESSION_STRATEGY_VERSION,
    present,
    segmentation,
    maxSegments: maxSegments ?? 2,
    pause,
    punctuation: "preserve",
    delivery,
  });
}
