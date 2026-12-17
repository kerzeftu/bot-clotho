import {
  BEHAVIOR_VALUES,
  EXPRESSION_VALUES,
} from "./persona/studio/package-format.js";

const QUESTION_END = /[?？]\s*$/u;

function normalizeForComparison(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("zh-CN")
    .replace(/[\p{P}\p{S}\s]/gu, "");
}

function opening(value) {
  const normalized = normalizeForComparison(value);
  const commonOpening = normalized.match(/^(?:哈{2,}|嘿{2,}|呵{2,}|h{3,}|2{3,}|3{3,}|嗯{2,}|哦{2,})/u);
  if (commonOpening) return commonOpening[0][0];
  return Array.from(normalized).slice(0, 2).join("");
}

function bigrams(value) {
  const chars = Array.from(normalizeForComparison(value));
  if (chars.length < 2) return chars;
  return chars.slice(0, -1).map((char, index) => `${char}${chars[index + 1]}`);
}

function similarity(left, right) {
  const leftItems = bigrams(left);
  const rightItems = bigrams(right);
  if (!leftItems.length || !rightItems.length) {
    return normalizeForComparison(left) === normalizeForComparison(right) ? 1 : 0;
  }
  const counts = new Map();
  for (const item of leftItems) counts.set(item, (counts.get(item) ?? 0) + 1);
  let overlap = 0;
  for (const item of rightItems) {
    const remaining = counts.get(item) ?? 0;
    if (remaining > 0) {
      overlap += 1;
      counts.set(item, remaining - 1);
    }
  }
  return (2 * overlap) / (leftItems.length + rightItems.length);
}

export function buildStyleFlags(
  history,
  draftText,
  {
    recentStickerRepeat = false,
    stickerSent = false,
    stickerRepeatSurfaced = false,
    silenceAllowed = false,
    maxAssistantMessages = 24,
  } = {},
) {
  const assistantReplies = (Array.isArray(history) ? history : [])
    .filter(
      (message) =>
        message?.role === "assistant" &&
        typeof message.content === "string" &&
        message.content.trim(),
    )
    .slice(-Math.max(1, Math.min(50, maxAssistantMessages)))
    .map((message) => message.content.trim());

  let consecutiveQuestions = 0;
  for (let index = assistantReplies.length - 1; index >= 0; index -= 1) {
    if (!QUESTION_END.test(assistantReplies[index])) break;
    consecutiveQuestions += 1;
  }

  const draftOpening = opening(draftText);
  const recentOpenings = assistantReplies
    .slice(-5)
    .map((reply) => opening(reply))
    .filter(Boolean);
  const repeatedOpening =
    Boolean(draftOpening) &&
    recentOpenings.some((candidate) => candidate === draftOpening);

  const draftSimilarity = assistantReplies
    .slice(-8)
    .reduce(
      (maximum, reply) => Math.max(maximum, similarity(draftText, reply)),
      0,
    );

  return {
    consecutive_questions: consecutiveQuestions,
    repeated_opening: repeatedOpening,
    draft_similarity: Math.round(draftSimilarity * 100) / 100,
    recent_sticker_repeat: recentStickerRepeat === true,
    sticker_sent: stickerSent === true,
    sticker_repeat_surfaced: stickerRepeatSurfaced === true,
    silence_allowed: silenceAllowed === true,
  };
}

export function normalizeStyleFlags(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      consecutive_questions: 0,
      repeated_opening: false,
      draft_similarity: 0,
      recent_sticker_repeat: false,
      sticker_sent: false,
      sticker_repeat_surfaced: false,
      silence_allowed: false,
    };
  }
  const consecutive = Number(raw.consecutive_questions);
  const similarityValue = Number(raw.draft_similarity);
  return {
    consecutive_questions:
      Number.isInteger(consecutive) && consecutive >= 0
        ? Math.min(consecutive, 50)
        : 0,
    repeated_opening: raw.repeated_opening === true,
    draft_similarity:
      Number.isFinite(similarityValue) && similarityValue >= 0
        ? Math.min(similarityValue, 1)
        : 0,
    recent_sticker_repeat: raw.recent_sticker_repeat === true,
    sticker_sent: raw.sticker_sent === true,
    sticker_repeat_surfaced: raw.sticker_repeat_surfaced === true,
    silence_allowed: raw.silence_allowed === true,
  };
}

export const EXPRESSION_STRATEGY_VERSION = 1;

export const EXPRESSION_STRATEGY_DEFAULTS = Object.freeze({
  length: "balanced",
  allowTopicSkip: true,
  allowOmission: true,
  punctuationTone: "natural",
  preferCompleteExplanation: false,
  segmentation: "natural",
});

const LENGTH_BY_EXPRESSION = Object.freeze({
  short: "brief",
  balanced: "balanced",
  long: "full",
});
const LENGTH_BY_TENDENCY = Object.freeze({
  low: "brief",
  medium: "balanced",
  high: "full",
});
const OMISSION_BY_EXPRESSION = Object.freeze({ avoid: false, allowed: true });
const PUNCTUATION_BY_EXPRESSION = Object.freeze({
  minimal: "minimal",
  natural: "natural",
  expressive: "expressive",
});
const PUNCTUATION_BY_TENDENCY = Object.freeze({
  low: "minimal",
  medium: "natural",
  high: "expressive",
});
const SEGMENTATION_BY_TENDENCY = Object.freeze({
  low: "single",
  medium: "natural",
  high: "multiple",
});
const EXPLANATION_BY_EXPRESSION = Object.freeze({
  brief: false,
  thorough: true,
});
const EXPLANATION_BY_TENDENCY = Object.freeze({ low: false, high: true });
const TOPIC_SKIP_BY_TENDENCY = Object.freeze({ low: false, high: true });
const NEGATIVE_USER_EMOTIONS = new Set([
  "sad",
  "hurt",
  "anxious",
  "angry",
  "tired",
  "confused",
]);

function strategyRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

function personaRecord(input) {
  const direct = strategyRecord(input.persona);
  if (direct) return direct;
  if (
    strategyRecord(input.expression) ||
    strategyRecord(input.behavior) ||
    strategyRecord(input.tendencies)
  ) {
    return input;
  }
  return null;
}

function expressionValue(input, field) {
  const expression = strategyRecord(personaRecord(input)?.expression);
  const value = expression?.[field];
  const allowed = EXPRESSION_VALUES[field];
  if (typeof value !== "string" || !allowed?.includes(value)) {
    return "unspecified";
  }
  return value;
}

function behaviorValue(input, key) {
  const tendencies =
    strategyRecord(input.tendencies) ??
    strategyRecord(input.persona?.tendencies);
  const entry = strategyRecord(tendencies?.[key]);
  if (entry && typeof entry.value === "string") {
    if (
      entry.value === "unspecified" ||
      !BEHAVIOR_VALUES.includes(entry.value)
    ) {
      return null;
    }
    return {
      value: entry.value,
      source: entry.source === "manager" ? "manager" : "tendency",
    };
  }
  const behavior =
    strategyRecord(input.behavior) ?? strategyRecord(input.persona?.behavior);
  const raw = behavior?.[key];
  if (typeof raw !== "string" || !BEHAVIOR_VALUES.includes(raw)) return null;
  if (raw === "unspecified") return null;
  return { value: raw, source: "tendency" };
}

function resolveStrategyDirective({
  expression,
  personaMap = null,
  tendency = null,
  tendencyMap = null,
  context,
  fallback,
}) {
  if (expression === "adaptive") {
    return context !== undefined
      ? { value: context, source: "context" }
      : { value: fallback, source: "default" };
  }
  if (expression !== "unspecified" && personaMap) {
    const mapped = Object.hasOwn(personaMap, expression)
      ? personaMap[expression]
      : undefined;
    if (mapped !== undefined) return { value: mapped, source: "persona" };
  }
  if (tendency && tendencyMap) {
    const mapped = Object.hasOwn(tendencyMap, tendency.value)
      ? tendencyMap[tendency.value]
      : undefined;
    if (mapped !== undefined) return { value: mapped, source: tendency.source };
  }
  if (context !== undefined) return { value: context, source: "context" };
  return { value: fallback, source: "default" };
}

function currentEmotion(value) {
  const record = strategyRecord(value);
  if (!record) return null;
  const emotion = typeof record.emotion === "string" ? record.emotion : "";
  const intensity = Number(record.intensity ?? record.emotionIntensity);
  if (!emotion || !Number.isFinite(intensity) || intensity < 0.5) return null;
  return emotion;
}

function relationshipKind(value) {
  const relationship =
    typeof value === "string" ? value : strategyRecord(value)?.label;
  if (typeof relationship !== "string") return null;
  if (relationship.includes("刚开始")) return "new";
  if (relationship.includes("比较熟悉")) return "close";
  if (relationship.includes("一定熟悉") || relationship.includes("熟悉")) {
    return "familiar";
  }
  return null;
}

function isGroupConversation(value) {
  return value === "group" || value === "group_chat";
}

function safetyRestricted(safety) {
  const record = strategyRecord(safety);
  if (!record) return false;
  if (
    typeof record.level === "string" &&
    record.level.trim() &&
    record.level.trim() !== "ordinary"
  ) {
    return true;
  }
  const style = strategyRecord(record.style);
  return Boolean(
    style &&
      (style.noAttack === true ||
        style.noDeliberateSilence === true ||
        style.noTypos === true ||
        style.noDramaDelay === true ||
        style.noReview === true),
  );
}

/**
 * 纯计算的回合表达策略合成：只读取传入的快照/状态并返回描述性倾向，
 * 不做 I/O、随机、模型调用或正文改写。人格字段优先，manager override
 * 已在 tendencies 中体现；adaptive 随情境，系统默认仅作 fallback。
 */
export function composeExpressionStrategy(input = {}) {
  const data = strategyRecord(input) ?? {};
  const persona = personaRecord(data);

  const expressiveness = behaviorValue(data, "expressiveness");
  const initiative = behaviorValue(data, "initiative");
  const interest = behaviorValue(data, "interestParticipation");
  const humor = behaviorValue(data, "humor");

  const userText = String(
    data.userText ?? data.text ?? data.event?.text ?? "",
  ).trim();
  const textLength = Array.from(userText).length;
  const userQuestion = /[?？]/u.test(userText);
  const group = isGroupConversation(
    data.conversationType ?? data.scope ?? data.event?.scope,
  );
  const relationship = relationshipKind(
    data.relationship ?? data.profile?.relationship,
  );
  const botEmotion = currentEmotion(data.emotion);
  const userEmotion = currentEmotion(data.userEmotion);
  const negativeUserEmotion = Boolean(
    userEmotion && NEGATIVE_USER_EMOTIONS.has(userEmotion),
  );

  let contextLength;
  if (textLength >= 80) contextLength = "full";
  else if (group || (textLength > 0 && textLength <= 6)) {
    contextLength = "brief";
  }

  let contextPunctuation;
  if (botEmotion === "playful" || botEmotion === "curious") {
    contextPunctuation = "expressive";
  } else if (botEmotion === "tired" || botEmotion === "annoyed") {
    contextPunctuation = "minimal";
  } else if (negativeUserEmotion) {
    contextPunctuation = "natural";
  } else if (userEmotion === "happy" || userEmotion === "excited") {
    contextPunctuation = "expressive";
  }

  let contextSegmentation;
  if (
    group ||
    negativeUserEmotion ||
    botEmotion === "tired" ||
    botEmotion === "annoyed"
  ) {
    contextSegmentation = "single";
  }

  let contextTopicSkip;
  if (
    group ||
    relationship === "new" ||
    negativeUserEmotion ||
    botEmotion === "concerned"
  ) {
    contextTopicSkip = false;
  } else if (relationship === "close") {
    contextTopicSkip = true;
  }

  let contextOmission;
  if (relationship === "new" || negativeUserEmotion) {
    contextOmission = false;
  } else if (relationship === "close" || group) {
    contextOmission = true;
  }

  let contextExplanation;
  if (
    textLength >= 80 ||
    (userQuestion && textLength >= 24)
  ) {
    contextExplanation = true;
  } else if (
    (textLength > 0 && textLength <= 6) ||
    negativeUserEmotion
  ) {
    contextExplanation = false;
  }

  const length = resolveStrategyDirective({
    expression: expressionValue(data, "length"),
    personaMap: LENGTH_BY_EXPRESSION,
    tendency: expressiveness,
    tendencyMap: LENGTH_BY_TENDENCY,
    context: contextLength,
    fallback: EXPRESSION_STRATEGY_DEFAULTS.length,
  });
  const allowOmission = resolveStrategyDirective({
    expression: expressionValue(data, "omission"),
    personaMap: OMISSION_BY_EXPRESSION,
    context: contextOmission,
    fallback: EXPRESSION_STRATEGY_DEFAULTS.allowOmission,
  });
  const punctuationTendency =
    expressiveness ?? (humor?.value === "high" ? humor : null);
  const punctuationTendencyMap = !punctuationTendency
    ? null
    : expressiveness
      ? PUNCTUATION_BY_TENDENCY
      : { high: "expressive" };
  const punctuation = resolveStrategyDirective({
    expression: expressionValue(data, "punctuation"),
    personaMap: PUNCTUATION_BY_EXPRESSION,
    tendency: punctuationTendency,
    tendencyMap: punctuationTendencyMap,
    context: contextPunctuation,
    fallback: EXPRESSION_STRATEGY_DEFAULTS.punctuationTone,
  });
  const preferCompleteExplanation = resolveStrategyDirective({
    expression: expressionValue(data, "explanation"),
    personaMap: EXPLANATION_BY_EXPRESSION,
    tendency: interest,
    tendencyMap: EXPLANATION_BY_TENDENCY,
    context: contextExplanation,
    fallback: EXPRESSION_STRATEGY_DEFAULTS.preferCompleteExplanation,
  });
  const segmentation = resolveStrategyDirective({
    expression: "unspecified",
    tendency: expressiveness,
    tendencyMap: SEGMENTATION_BY_TENDENCY,
    context: contextSegmentation,
    fallback: EXPRESSION_STRATEGY_DEFAULTS.segmentation,
  });
  const allowTopicSkip = resolveStrategyDirective({
    expression: "unspecified",
    tendency: initiative,
    tendencyMap: TOPIC_SKIP_BY_TENDENCY,
    context: contextTopicSkip,
    fallback: EXPRESSION_STRATEGY_DEFAULTS.allowTopicSkip,
  });

  const restricted = safetyRestricted(data.safety ?? data.capabilities);
  const directives = {
    length: length.value,
    allowTopicSkip: allowTopicSkip.value,
    allowOmission: allowOmission.value,
    punctuationTone: punctuation.value,
    preferCompleteExplanation: preferCompleteExplanation.value,
    segmentation: segmentation.value,
  };
  const sources = {
    length: length.source,
    allowTopicSkip: allowTopicSkip.source,
    allowOmission: allowOmission.source,
    punctuationTone: punctuation.source,
    preferCompleteExplanation: preferCompleteExplanation.source,
    segmentation: segmentation.source,
  };
  if (restricted) {
    // 安全/能力限制优先于人格倾向；与 A2 一致，只收紧表达，不改变权限判断。
    directives.allowTopicSkip = false;
    directives.allowOmission = false;
    directives.preferCompleteExplanation = true;
    directives.punctuationTone = "natural";
    directives.segmentation = "natural";
    for (const key of [
      "allowTopicSkip",
      "allowOmission",
      "preferCompleteExplanation",
      "punctuationTone",
      "segmentation",
    ]) {
      sources[key] = "safety";
    }
  }

  const flags = normalizeStyleFlags(data.styleFlags);
  const hints = [];
  if (flags.repeated_opening || flags.draft_similarity >= 0.6) {
    hints.push("避免复用最近的开头或相近句式，换一种进入对话的方式");
  }
  if (flags.consecutive_questions >= 2) {
    hints.push("最近已连续发问，避免再次把回复写成连续反问");
  }
  if (flags.recent_sticker_repeat) {
    hints.push("最近重复发表情或梗，优先用文字承接，不重复同一个梗");
  }
  if (flags.silence_allowed) {
    hints.push("当前可安静收束，可简短回应，不必强行开启新话题");
  }
  if (relationship === "new") {
    hints.push("关系刚开始，保持分寸，不预设亲密或擅自跳题");
  } else if (relationship === "close") {
    hints.push("关系较熟悉，可按人格倾向自然省略或跳题");
  }
  if (negativeUserEmotion) {
    hints.push("用户情绪偏低落，先照顾感受，不急着转移话题");
  }
  if (restricted) {
    hints.push("当前安全或能力限制收紧表达，以准确完整为先，不跳题不省略");
  }
  if (group) {
    hints.push("当前是群聊，回应面向当前话题与在场成员，不夹带私聊或无关成员信息");
  }

  const lengthText = {
    brief: "简洁（只保留核心回应）",
    balanced: "适中（按内容自然展开，不堆客套）",
    full: "充分（需要时完整说明，不堆客服式铺垫）",
  }[directives.length];
  const segmentationText = {
    single: "尽量合并为单段，避免连续多条",
    natural: "按语义自然分段，不强制断句",
    multiple: "可按语义分成多个短段，保持停顿自然",
  }[directives.segmentation];
  const punctuationText = {
    minimal: "标点克制，可省去不必要的句末标点，少用感叹、语气词与符号",
    natural: "标点自然、服务于语气；句末标点按需要取舍，不必每句都用句号收尾",
    expressive: "标点随情绪起伏，可省去不必要的句末句号，适度使用问号、感叹号、省略号或语气词",
  }[directives.punctuationTone];
  const text = [
    "【本回合表达策略（纯规则合成，只调节表达倾向）】",
    `- 长度倾向：${lengthText}`,
    `- 允许跳题：${directives.allowTopicSkip ? "可以顺势换到用户当前话题或自然收束，不必硬接旧话题" : "先回应用户当前话题，不主动转移"}`,
    `- 允许省略：${directives.allowOmission ? "可自然省略双方已明确的信息与客套" : "不省略关键信息与承接语，避免突兀"}`,
    `- 标点语气：${punctuationText}`,
    `- 优先完整解释：${directives.preferCompleteExplanation ? "需要解释时优先完整说明因果与条件" : "解释从简，先给结论或直接回应"}`,
    `- 分段倾向：${segmentationText}`,
    ...(hints.length ? [`- 注意：${hints.join("；")}`] : []),
    "以上仅调节表达方式，不改变事实、数字、条件、安全、权限、受众、工具与投递；人格的具体语言设定可在此基础上细化，但与安全、事实等约束冲突时以约束为准。",
  ].join("\n");

  return {
    version: EXPRESSION_STRATEGY_VERSION,
    directives,
    sources,
    hints,
    safetyRestricted: restricted,
    text,
  };
}
