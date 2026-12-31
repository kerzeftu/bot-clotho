import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { defaultConfig, saveConfig } from "../src/config.js";
import { SECRET_REGISTRY, preserveBlankSecrets } from "../src/config/secret-registry.js";

test("secret registry lists provider credentials declaratively", () => {
  assert.equal(SECRET_REGISTRY.length, 10);
  assert.deepEqual(
    SECRET_REGISTRY.filter((entry) => entry.path).map((entry) => entry.path.join(".")),
    [
      "ai.apiKey",
      "qq.secret",
      "onebot.token",
      "webSearch.apiKey",
      "inputMedia.asr.apiKey",
      "inputMedia.vision.apiKey",
      "mediaGeneration.image.apiKey",
      "mediaGeneration.audio.apiKey",
      "vector.remote.apiKey",
    ],
  );
});

test("blank registry values preserve static and bridge secrets", () => {
  const previous = structuredClone(defaultConfig);
  previous.ai.apiKey = "ai-secret";
  previous.webSearch.apiKey = "search-secret";
  previous.vector = { ...(previous.vector ?? {}), remote: { ...(previous.vector?.remote ?? {}), apiKey: "vector-secret" } };
  previous.bridges.instances = [
    { instanceId: "one", transport: { token: "bridge-one" } },
    { instanceId: "two", transport: { token: "bridge-two" } },
  ];
  const next = structuredClone(previous);
  next.ai.apiKey = "  ";
  next.webSearch.apiKey = "";
  next.vector.remote.apiKey = "\t";
  next.bridges.instances = [
    { instanceId: "two", transport: { token: "" } },
    { instanceId: "one", transport: { token: "" } },
  ];
  preserveBlankSecrets(next, previous);
  assert.equal(next.ai.apiKey, "ai-secret");
  assert.equal(next.webSearch.apiKey, "search-secret");
  assert.equal(next.vector.remote.apiKey, "vector-secret");
  assert.deepEqual(next.bridges.instances.map((item) => item.transport.token), [
    "bridge-two",
    "bridge-one",
  ]);
});

test("saveConfig keeps provider secrets through the registry", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "secret-registry-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await saveConfig(root, {
    webSearch: { apiKey: "search-secret" },
    mediaGeneration: { image: { apiKey: "image-secret" } },
  });
  const saved = await saveConfig(root, {
    webSearch: { apiKey: "" },
    mediaGeneration: { image: { apiKey: "  " } },
  });
  assert.equal(saved.webSearch.apiKey, "search-secret");
  assert.equal(saved.mediaGeneration.image.apiKey, "image-secret");
});
