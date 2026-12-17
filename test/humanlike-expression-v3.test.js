import assert from "node:assert/strict";
import test from "node:test";

import { composeExpressionStrategy } from "../src/conversation-style.js";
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

test("invalid gateway strategy falls back to legacy behavior", () => {
  const normalized = normalizeExpressionStrategy({ present: true, segmentation: "invalid" });
  assert.equal(normalized.segmentation, "unset");
  const plan = buildExpressionPlan({ text: "一段普通回复。", strategy: { segmentation: "invalid" } });
  assert.equal(plan.units.filter((unit) => unit.kind === "text").length, 1);
});
