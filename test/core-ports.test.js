import assert from "node:assert/strict";
import test from "node:test";

import { assertCorePort, CORE_PORTS } from "../src/core/ports.js";

test("Core ports expose only host-owned structural contracts", () => {
  assert.deepEqual(CORE_PORTS.persistence, ["read", "write", "transaction"]);
  assert.deepEqual(CORE_PORTS.transport, ["send", "typing"]);
  const persistence = {
    read() {},
    write() {},
    transaction() {},
  };
  const transport = { send() {}, typing() {} };
  assert.equal(assertCorePort("persistence", persistence), persistence);
  assert.equal(assertCorePort("transport", transport), transport);
});

test("Core ports reject incomplete adapters", () => {
  assert.throws(
    () => assertCorePort("transport", { send() {} }),
    /Core port transport 缺少方法: typing/u,
  );
  assert.throws(() => assertCorePort("unknown", {}), /未知 Core port/u);
});
