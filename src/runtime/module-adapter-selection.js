export function createModuleAdapterSelector({
  listAdapters,
  selectMatchingAdapter,
  ready = () => true,
}) {
  if (typeof listAdapters !== "function") throw new TypeError("listAdapters is required");
  if (typeof selectMatchingAdapter !== "function") {
    throw new TypeError("selectMatchingAdapter is required");
  }
  return function requireModuleAdapter(event, operation = "operation") {
    const entries = listAdapters();
    if (entries.length === 0) {
      const error = new Error(
        `controlPlane=modules：没有可用 OneBot 模块实例执行 ${operation}`,
      );
      error.code = "ONEBOT_MODULE_UNAVAILABLE";
      throw error;
    }
    const route = event?.route ?? event?.fact?.route ?? null;
    const target = event?.target ?? event?.fact?.target ?? null;
    const explicit =
      event &&
      typeof event === "object" &&
      ((route?.botAccountId !== undefined &&
        route?.botAccountId !== null &&
        String(route.botAccountId).trim() !== "") ||
        (target?.instanceId !== undefined &&
          target?.instanceId !== null &&
          String(target.instanceId).trim() !== "") ||
        (target?.accountId !== undefined &&
          target?.accountId !== null &&
          String(target.accountId).trim() !== "") ||
        (route?.namespace !== undefined &&
          route?.namespace !== null &&
          String(route.namespace).trim() !== ""));
    const matched = selectMatchingAdapter(event);
    if (matched) return matched;
    if (explicit) {
      const error = new Error(
        `controlPlane=modules：无法按 route/target 唯一匹配 OneBot 模块实例执行 ${operation}`,
      );
      error.code = "ONEBOT_MODULE_AMBIGUOUS";
      throw error;
    }
    if (entries.length === 1) return entries[0].adapter;
    const readyEntries = entries.filter((entry) => ready(entry.adapter));
    if (readyEntries.length === 1) return readyEntries[0].adapter;
    const error = new Error(
      `controlPlane=modules：存在多个 OneBot 模块实例，无法无歧义执行 ${operation}`,
    );
    error.code = "ONEBOT_MODULE_AMBIGUOUS";
    throw error;
  };
}
