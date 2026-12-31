import { moduleAdapterReady } from "./bridge-selection.js";

export function createOneBotModuleFacade({
  listAdapters,
  pickPrimaryAdapter,
  selectMatchingAdapter,
  requireAdapter,
}) {
  const target = {
    channel: "onebot",
    get adapter() {
      return pickPrimaryAdapter();
    },
    get observedAccountId() {
      return pickPrimaryAdapter()?.observedAccountId ?? null;
    },
    get selfId() {
      return pickPrimaryAdapter()?.selfId ?? null;
    },
    status() {
      const adapter = pickPrimaryAdapter();
      if (!adapter) {
        return {
          channel: "onebot",
          enabled: false,
          running: false,
          state: "stopped",
          ready: false,
          selfId: null,
          observedAccountId: null,
          accountKey: null,
          reason: "no-active-module-instance",
        };
      }
      const status = adapter.status?.();
      return status && typeof status === "object"
        ? status
        : { channel: "onebot", ready: false, state: "unknown" };
    },
    target() {
      return pickPrimaryAdapter()?.target?.() ?? null;
    },
    canServe(route) {
      if (route?.platform !== "onebot") return false;
      const readyEntries = listAdapters().filter((entry) =>
        moduleAdapterReady(entry.adapter),
      );
      if (readyEntries.length === 0) return false;
      const botAccountId =
        route.botAccountId !== undefined && route.botAccountId !== null
          ? String(route.botAccountId).trim()
          : "";
      const namespace =
        route.namespace !== undefined && route.namespace !== null
          ? String(route.namespace).trim()
          : "";
      if (!botAccountId) return readyEntries.length === 1;
      return readyEntries.some(
        (entry) =>
          String(entry.adapter.observedAccountId ?? "") === botAccountId &&
          (!namespace ||
            String(
              entry.adapter.target?.().namespace ?? entry.namespace ?? "default",
            ) === namespace),
      );
    },
    interactionCapabilities(event) {
      const adapter = selectMatchingAdapter(event) ?? pickPrimaryAdapter();
      if (!adapter || typeof adapter.interactionCapabilities !== "function") {
        return {};
      }
      return adapter.interactionCapabilities(event) ?? {};
    },
  };
  return new Proxy(target, {
    get(obj, prop, receiver) {
      if (typeof prop !== "string") return Reflect.get(obj, prop, receiver);
      if (prop in obj) return Reflect.get(obj, prop, receiver);
      const primary = pickPrimaryAdapter();
      if (primary) {
        const value = primary[prop];
        if (typeof value !== "function") return value;
      }
      return (...args) => {
        const adapter = requireAdapter(args[0], prop);
        const value = adapter[prop];
        if (typeof value !== "function") return value;
        return value.apply(adapter, args);
      };
    },
  });
}
