import test from "node:test";
import assert from "node:assert/strict";
import { createSocialStateRuntime } from "../src/runtime/social-state-bootstrap.js";

test("social state bootstrap initializes profile, activity recovery, relationships and rhythm", async () => {
  const calls = [];
  class Profile { constructor(storage, options) { calls.push(["profile", storage, options]); } async init() { calls.push("profile.init"); } }
  class Activity { constructor(storage) { calls.push(["activity", storage]); } async recover() { calls.push("activity.recover"); return { ok: true }; } }
  class Relationships { constructor(storage, options) { calls.push(["relationships", storage, options]); } }
  class Rhythm { constructor(storage) { calls.push(["rhythm", storage]); } }
  const result = await createSocialStateRuntime({
    storage: "storage", sources: "sources", learning: "learning", logger: "logger",
    ProfileServiceClass: Profile, ActivityServiceClass: Activity,
    RelationshipServiceClass: Relationships, RhythmServiceClass: Rhythm,
  });
  assert.ok(result.profile);
  assert.ok(result.activity);
  assert.ok(result.relationships);
  assert.ok(result.rhythm);
  assert.deepEqual(calls.map((entry) => Array.isArray(entry) ? entry[0] : entry), [
    "profile", "profile.init", "activity", "activity.recover", "relationships", "rhythm",
  ]);
});
