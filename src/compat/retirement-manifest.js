/**
 * Evidence-backed compatibility inventory.
 *
 * A facade may only be deleted after its consumers and external contract are
 * both retired. This manifest is deliberately data-only so audits can compare
 * it with the import graph without changing runtime behavior.
 */
export const COMPAT_RETIREMENT_MANIFEST = Object.freeze([
  Object.freeze({
    module: "delivery",
    status: "facade",
    consumers: ["external callers until next major"],
    condition: "no external imports remain",
  }),
  Object.freeze({
    module: "typing",
    status: "facade",
    consumers: ["external callers until next major"],
    condition: "no external imports remain",
  }),
  Object.freeze({
    module: "conversation",
    status: "active",
    consumers: ["src/engine.js", "src/index.js"],
    sourceConsumers: ["src/engine.js", "src/index.js"],
    condition: "replace command and coordinator compatibility contract",
  }),
  Object.freeze({
    module: "memory",
    status: "active",
    consumers: ["src/engine.js", "src/index.js", "src/memory.js", "src/server.js"],
    sourceConsumers: ["src/index.js", "src/memory.js", "src/server.js"],
    condition: "migrate all listed consumers to a stable service contract",
  }),
  Object.freeze({
    module: "profile",
    status: "active",
    consumers: ["src/engine.js", "src/index.js"],
    sourceConsumers: ["src/engine.js", "src/index.js"],
    condition: "migrate all listed consumers to a stable service contract",
  }),
  Object.freeze({
    module: "bridge-ingress",
    status: "active",
    consumers: ["src/index.js"],
    sourceConsumers: ["src/index.js", "src/bridges/modules/onebot-client.js", "src/bridges/modules/qq-official.js"],
    condition: "replace legacy ingress producer contract",
  }),
]);
