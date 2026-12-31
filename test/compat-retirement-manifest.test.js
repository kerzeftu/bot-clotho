import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { COMPAT_RETIREMENT_MANIFEST } from "../src/compat/retirement-manifest.js";

test("compat retirement manifest names every retained facade and its exit condition", async () => {
  const docs = await readFile(path.resolve("docs/COMPAT-RETIREMENT.md"), "utf8");
  assert.ok(COMPAT_RETIREMENT_MANIFEST.length >= 6);
  for (const entry of COMPAT_RETIREMENT_MANIFEST) {
    await access(path.resolve("src/compat", `${entry.module}.js`));
    assert.ok(entry.consumers.length > 0, entry.module);
    assert.ok(entry.condition.length > 0, entry.module);
    assert.match(docs, new RegExp(entry.module.replaceAll("-", "[-/]"), "u"));
  }
});

test("only pure delivery and typing facades are marked facade", () => {
  const facades = COMPAT_RETIREMENT_MANIFEST
    .filter((entry) => entry.status === "facade")
    .map((entry) => entry.module)
    .sort();
  assert.deepEqual(facades, ["delivery", "typing"]);
});

test("active compat entries retain evidence-backed source consumers", async () => {
  for (const entry of COMPAT_RETIREMENT_MANIFEST.filter((item) => item.status === "active")) {
    for (const consumer of entry.sourceConsumers) {
      const source = await readFile(path.resolve(consumer), "utf8");
      assert.match(source, new RegExp(`compat/${entry.module}\\.js`), `${entry.module}: ${consumer}`);
    }
  }
});
