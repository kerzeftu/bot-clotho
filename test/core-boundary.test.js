import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const root = path.resolve("src/core");
const forbidden = /from\s+["'][^"']*\/(?:adapters|server|persona|qzone|web-search|hub|provider)(?:\/|\.js["'])/u;

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await filesUnder(full)));
    else if (entry.isFile() && full.endsWith(".js")) result.push(full);
  }
  return result;
}

test("core domain does not import platform, web, persona, hub, or provider code", async () => {
  const files = await filesUnder(root);
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, forbidden, file);
  }
});
