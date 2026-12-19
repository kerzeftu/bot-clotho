import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { composeExpressionStrategy } from "../src/conversation-style.js";
import { STYLE_CONTRACT } from "../src/style.js";
import { validateV2PersonaPackage } from "../src/persona/studio/package-format.js";
import { buildExpressionPlan } from "../src/gateway/expression-plan.js";
import { normalizeExpressionStrategy } from "../src/gateway/expression-strategy.js";

const basePackage = {
  schemaVersion: 2,
  packageId: "test-humanlike",
  revision: 1,
  language: "zh-CN",
  displayName: "测试人格",
  sections: { identity: "身份", character: "性格", voice: "语气", interaction: "互动", examples: ["示例"] },
  behavior: { initiative: "medium", interestParticipation: "medium", expressiveness: "medium" },
  expression: { length: "short", omission: "allowed", punctuation: "minimal", explanation: "brief" },
};

test("v2 expression fields validate while legacy-shaped packages remain optional", () => {
  const result = validateV2PersonaPackage(basePackage);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.expression, basePackage.expression);
});

test("default Xi package uses adaptive casual punctuation and examples without full stops", () => {
  const pkg = JSON.parse(
    fs.readFileSync(new URL("../personas/fallback/xi.json", import.meta.url), "utf8"),
  );
  const result = validateV2PersonaPackage(pkg);
  assert.equal(result.ok, true);
  assert.equal(result.value.expression.punctuation, "adaptive");
  assert.match(result.value.sections.voice, /句末标点按语气取舍/);
  assert.ok(result.value.sections.examples.every((item) => !item.includes("。")));
});

test("expression strategy makes terminal punctuation a casual default and adapts to emotion", () => {
  const natural = composeExpressionStrategy({
    persona: { ...basePackage, expression: { ...basePackage.expression, punctuation: "natural" } },
  });
  assert.equal(natural.directives.punctuationTone, "natural");
  assert.match(natural.text, /不必每句都用句号收尾/);

  const adaptive = {
    ...basePackage,
    expression: { ...basePackage.expression, punctuation: "adaptive" },
  };
  const playful = composeExpressionStrategy({
    persona: adaptive,
    emotion: { emotion: "playful", intensity: 0.8 },
  });
  assert.equal(playful.directives.punctuationTone, "expressive");
  assert.match(playful.text, /可省去不必要的句末句号/);

  const tired = composeExpressionStrategy({
    persona: adaptive,
    emotion: { emotion: "tired", intensity: 0.8 },
  });
  assert.equal(tired.directives.punctuationTone, "minimal");
  assert.match(tired.text, /可省去不必要的句末标点/);
});

test("global style contract yields punctuation and expression details to the persona", () => {
  assert.match(STYLE_CONTRACT, /可被人格语言习惯与本回合表达策略细化/);
  assert.doesNotMatch(STYLE_CONTRACT, /优先级最高/);
  assert.match(STYLE_CONTRACT, /不必每句都补句号/);
  assert.doesNotMatch(STYLE_CONTRACT, /在嘛 -> 在。/);
});

test("strategy prioritizes persona expression and tightens under safety context", () => {
  const strategy = composeExpressionStrategy({ persona: basePackage, userText: "嗯", safety: { level: "ordinary" } });
  assert.equal(strategy.directives.length, "brief");
  assert.equal(strategy.directives.allowOmission, true);
  assert.equal(strategy.directives.punctuationTone, "minimal");

  const restricted = composeExpressionStrategy({ persona: basePackage, safety: { level: "restricted" } });
  assert.equal(restricted.directives.allowOmission, false);
  assert.equal(restricted.directives.preferCompleteExplanation, true);
});

test("gateway strategy segments existing sentences without rewriting text", () => {
  const text = "先说到这里。等你方便了再继续聊。";
  const plan = buildExpressionPlan({
    text,
    strategy: { present: true, segmentation: "natural", maxSegments: 2, pause: "natural" },
    maxUnits: 4,
    now: 1_000,
  });
  const joined = plan.units.filter((unit) => unit.kind === "text").map((unit) => unit.payload.text).join("");
  assert.equal(joined, text);
  assert.equal(plan.expression.strategy.present, true);
  assert.equal(plan.warnings.includes("segmented_by_strategy"), true);
});

test("review delivery guidance creates traceable semantic units before natural fallback", () => {
  const text = "先说到这里。等你方便了再继续聊。";
  const plan = buildExpressionPlan({
    text,
    strategy: {
      present: true,
      segmentation: "natural",
      maxSegments: 4,
      delivery: { mode: "semantic_units", units: ["先说到这里。", "等你方便了再继续聊。"], pause: "short" },
    },
    maxUnits: 4,
    now: 1_000,
  });
  assert.deepEqual(plan.units.filter((unit) => unit.kind === "text").map((unit) => unit.payload.text), [
    "先说到这里。",
    "等你方便了再继续聊。",
  ]);
  assert.equal(plan.warnings.includes("segmented_by_guidance"), true);
});

test("untraceable delivery guidance safely falls back to original text", () => {
  const text = "先说到这里。等你方便了再继续聊。";
  const plan = buildExpressionPlan({
    text,
    strategy: { present: true, delivery: { mode: "semantic_units", units: ["改写后的第一段", "第二段"] } },
    maxUnits: 4,
    now: 1_000,
  });
  assert.deepEqual(plan.units.filter((unit) => unit.kind === "text").map((unit) => unit.payload.text), [text]);
  assert.equal(plan.warnings.includes("guidance_untraceable"), true);
});

test("semantic guidance cannot split protected URLs or action results", () => {
  const text = "链接 https://example.test/a。请不要重复发送。";
  const plan = buildExpressionPlan({
    text,
    strategy: { delivery: { mode: "semantic_units", units: ["链接 https://example.test/", "a。请不要重复发送。"] } },
    maxUnits: 4,
    now: 1_000,
  });
  assert.deepEqual(plan.units.filter((unit) => unit.kind === "text").map((unit) => unit.payload.text), [text]);
  assert.equal(plan.warnings.includes("guidance_protected_content"), true);
});

test("invalid gateway strategy falls back to legacy behavior", () => {
  const normalized = normalizeExpressionStrategy({ present: true, segmentation: "invalid" });
  assert.equal(normalized.segmentation, "unset");
  const plan = buildExpressionPlan({ text: "一段普通回复。", strategy: { segmentation: "invalid" } });
  assert.equal(plan.units.filter((unit) => unit.kind === "text").length, 1);
});
