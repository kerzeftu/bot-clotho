/**
 * Minimal structural ports for extracting Core into another host.
 *
 * These are intentionally capability checks rather than concrete adapters:
 * platform packages own the implementation, while Core only relies on the
 * listed operations. Keeping the contract here prevents adapter details from
 * leaking into src/core.
 */

export const CORE_PORTS = Object.freeze({
  persistence: Object.freeze(["read", "write", "transaction"]),
  transport: Object.freeze(["send", "typing"]),
});

export function assertCorePort(name, value) {
  const required = CORE_PORTS[name];
  if (!required) throw new TypeError(`未知 Core port: ${name}`);
  if (!value || typeof value !== "object") {
    throw new TypeError(`Core port ${name} 必须是对象`);
  }
  const missing = required.filter((method) => typeof value[method] !== "function");
  if (missing.length) {
    throw new TypeError(`Core port ${name} 缺少方法: ${missing.join(", ")}`);
  }
  return value;
}
