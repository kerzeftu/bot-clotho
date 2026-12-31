import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import {
  createMigrationPreviewProvider,
  resolveStateRoot,
} from "../src/runtime/assembly-helpers.js";
import { createQzoneToolPublisher } from "../src/runtime/tool-publishers.js";

test("resolveStateRoot prefers CLOTHO and rejects blank values", () => {
  assert.equal(
    resolveStateRoot({
      env: { CLOTHO_STATE_ROOT: "/tmp/clotho", ALICE_STATE_ROOT: "/tmp/alice" },
      root: path,
    }),
    "/tmp/clotho",
  );
  assert.equal(
    resolveStateRoot({ env: { ALICE_STATE_ROOT: "/tmp/alice" }, root: path }),
    "/tmp/alice",
  );
  assert.throws(
    () => resolveStateRoot({ env: { CLOTHO_STATE_ROOT: "  " }, root: path }),
    /CLOTHO_STATE_ROOT/,
  );
});

test("assembly helpers preserve late-bound migration and qzone send semantics", async () => {
  const provider = createMigrationPreviewProvider({
    store: { previewLegacyMigration(input) { return { input }; } },
  });
  assert.deepEqual(provider({ limit: 2 }), { input: { limit: 2 } });
  assert.equal(createMigrationPreviewProvider({}), null);

  const publish = createQzoneToolPublisher({
    async publish(text, options) { return { status: "sent", text, options }; },
  });
  assert.deepEqual(await publish("x", { dryRun: false }), {
    status: "sent",
    text: "x",
    options: { dryRun: false },
  });

  await assert.rejects(
    createQzoneToolPublisher({
      async publish() { return { status: "unknown", reason: "timeout" }; },
    })("x"),
    (error) => error.code === "timeout" && error.dispatched === true,
  );
});
