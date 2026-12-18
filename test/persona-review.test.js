import test from "node:test";
import assert from "node:assert/strict";

import {
  boundedRegenerate,
  buildReviewDiagnostics,
  createReviewContext,
} from "../src/persona/studio/review.js";

test("review context shares one frozen persona snapshot and returns structured diagnostics", () => {
  const snapshot = Object.freeze({ personaId: "xi", packageRev: 3, systemPrompt: "汐" });
  const context = createReviewContext({ personaSnapshot: snapshot, draftText: "hello" });
  assert.equal(context.personaSnapshot, snapshot);
  assert.equal(buildReviewDiagnostics(context).valid, true);

  const invalid = buildReviewDiagnostics(
    createReviewContext({ personaSnapshot: Object.freeze({ personaId: "", packageRev: 0 }), draftText: " " }),
  );
  assert.equal(invalid.valid, false);
  assert.deepEqual(
    invalid.diagnostics.map((item) => item.code),
    ["snapshot.persona_id_missing", "snapshot.package_rev_invalid", "draft.empty"],
  );
});

test("bounded regeneration stops at the configured limit and reuses the snapshot", async () => {
  const snapshot = Object.freeze({ personaId: "xi", packageRev: 1 });
  const context = createReviewContext({ personaSnapshot: snapshot, draftText: "draft" });
  let calls = 0;
  const exhausted = await boundedRegenerate({
    context,
    maxAttempts: 2,
    generate: async (input) => {
      calls += 1;
      assert.equal(input.personaSnapshot, snapshot);
      return "";
    },
  });
  assert.equal(calls, 2);
  assert.equal(exhausted.ok, false);
  assert.equal(exhausted.attempts.length, 2);

  const accepted = await boundedRegenerate({
    context,
    maxAttempts: 2,
    generate: async () => "ok",
  });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.value, "ok");
  assert.equal(accepted.attempts.length, 1);
});
