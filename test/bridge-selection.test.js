import assert from "node:assert/strict";
import test from "node:test";

import {
  listUniqueAdapters,
  moduleAdapterReady,
  pickPrimaryAdapter,
  selectMatchingAdapter,
} from "../src/runtime/bridge-selection.js";

function entry(instanceId, accountId, namespace = "default", ready = true) {
  const adapter = {
    observedAccountId: accountId,
    status: () => ({ ready }),
    target: () => ({ namespace }),
  };
  return { instanceId, namespace, adapter };
}

test("bridge selection deduplicates adapters and prefers configured ready primary", () => {
  const first = entry("one", "100", "default", false);
  const second = entry("two", "200", "work", true);
  assert.equal(listUniqueAdapters([first, first, second]).length, 2);
  assert.equal(moduleAdapterReady(second.adapter), true);
  assert.equal(pickPrimaryAdapter([first, second], "two"), second.adapter);
});

test("bridge selection matches instance, account and namespace without guessing", () => {
  const first = entry("one", "100", "default");
  const second = entry("two", "200", "work");
  assert.equal(selectMatchingAdapter([first, second], { target: { instanceId: "two" } }), second.adapter);
  assert.equal(selectMatchingAdapter([first, second], { route: { botAccountId: "100" } }), first.adapter);
  assert.equal(selectMatchingAdapter([first, second], { route: { namespace: "work" } }), second.adapter);
  assert.equal(selectMatchingAdapter([first, second], {}), null);
});
