import test from "node:test";
import assert from "node:assert/strict";
import { isApplicableExperience, normalizeExperienceCandidate } from "../src/evolution/experience-candidate.js";

test("experience candidate applies only to its declared scope", () => {
  const candidate = normalizeExperienceCandidate({
    kind: "experience",
    owner: "user",
    scope: "private:u1",
    evidence: { sent: ["delivery-1"] },
    applicability: { scopes: ["private:u1"] },
    content: "用户在疲惫时更适合简短回复",
  });
  assert.equal(isApplicableExperience(candidate, { scope: "private:u1", owner: "user" }), true);
  assert.equal(isApplicableExperience(candidate, { scope: "group:g1", owner: "user" }), false);
});

test("experience candidate rejects invalid owner and missing scope", () => {
  assert.throws(() => normalizeExperienceCandidate({ kind: "fact", owner: "unknown", evidence: {} }), /owner/);
  assert.throws(() => normalizeExperienceCandidate({ kind: "fact", owner: "user", evidence: {} }), /scope/);
});
