import assert from "node:assert/strict";
import test from "node:test";
import { createModuleAdapterSelector } from "../src/runtime/module-adapter-selection.js";

function selector(entries, match = () => null) {
  return createModuleAdapterSelector({
    listAdapters: () => entries,
    selectMatchingAdapter: match,
    ready: (adapter) => adapter.ready === true,
  });
}

test("module adapter selector preserves explicit matching and safe ambiguity errors", () => {
  const one = { adapter: { id: "one", ready: true }, instanceId: "one" };
  const two = { adapter: { id: "two", ready: true }, instanceId: "two" };
  assert.equal(selector([one], () => one.adapter)({}), one.adapter);
  assert.equal(selector([one])({}), one.adapter);
  assert.throws(
    () => selector([])({}, "send"),
    (error) => error.code === "ONEBOT_MODULE_UNAVAILABLE" && error.message.includes("send"),
  );
  assert.throws(
    () => selector([one, two])({}, "send"),
    (error) => error.code === "ONEBOT_MODULE_AMBIGUOUS",
  );
});

test("explicit route/target mismatch never falls back to another module", () => {
  const one = { adapter: { id: "one", ready: true }, instanceId: "one" };
  const requireAdapter = selector([one]);
  assert.throws(
    () => requireAdapter({ target: { instanceId: "missing" } }),
    (error) => error.code === "ONEBOT_MODULE_AMBIGUOUS",
  );
});
