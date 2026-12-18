import test from "node:test";
import assert from "node:assert/strict";
import { validateV2PersonaPackage } from "../src/persona/studio/package-format.js";

test("v2 persona accepts optional implementation tendencies without pretending percentages", () => {
  const result = validateV2PersonaPackage({
    schemaVersion: 2,
    packageId: "procedural-fixture",
    revision: 1,
    displayName: "Fixture",
    sections: { identity: "A fixture persona" },
    implementation: {
      global: "mixed",
      perDimension: { social: "procedural", expression: "nonProcedural" },
    },
    nonProcedural: { thinking: "允许结合语境形成新联想" },
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.implementation.global, "mixed");
  assert.equal(result.value.implementation.perDimension.social, "procedural");
  assert.equal(result.value.nonProcedural.thinking, "允许结合语境形成新联想");
});

test("implementation cannot carry executable or permission fields", () => {
  const result = validateV2PersonaPackage({
    schemaVersion: 2,
    packageId: "bad-fixture",
    revision: 1,
    displayName: "Fixture",
    sections: { identity: "A fixture persona" },
    implementation: { global: "mixed", perDimension: { script: "procedural" } },
  });
  assert.equal(result.ok, false);
});
