import test from "node:test";
import assert from "node:assert/strict";
import { createTemplateRuntime } from "../src/runtime/template-runtime.js";

test("template runtime assembles owners and host with the supplied boundaries", () => {
  const calls = [];
  class Owners {
    constructor(options) {
      calls.push(["owners", options]);
    }
  }
  class Host {
    constructor(options) {
      calls.push(["host", options]);
      Object.assign(this, options);
    }
  }
  const accountService = {};
  const personaRuntime = {};
  const snapshotService = {};
  const getConfig = () => ({ });
  const guardSend = () => true;
  const ready = () => true;
  const admit = () => {};
  const fence = () => {};
  const host = createTemplateRuntime({
    accountService,
    personaRuntime,
    snapshotService,
    getConfig,
    guardSend,
    ready,
    admit,
    fence,
    TemplateHostClass: Host,
    TemplateOwnersClass: Owners,
  });
  assert.equal(calls[0][0], "owners");
  assert.deepEqual(calls[0][1], { accountService, personaRuntime, snapshotService });
  assert.equal(calls[1][0], "host");
  assert.equal(host.owners, calls[0][1] ? calls[1][1].owners : null);
  assert.equal(host.getConfig, getConfig);
  assert.equal(host.guardSend, guardSend);
  assert.equal(host.ready, ready);
  assert.equal(host.admit, admit);
  assert.equal(host.fence, fence);
});
