export function createBridgesModuleFacade({
  getPrimary,
  listAdapters,
  canServe,
  qzoneRoute,
  reconcile,
  setFenceHandler,
  setOwnerChangeHandler,
  configEffective,
}) {
  return {
    get primary() {
      return getPrimary();
    },
    async status() {
      const entries = listAdapters();
      const instances = entries.map((entry) => {
        let status = null;
        try {
          status = entry.adapter.status?.() ?? null;
        } catch {
          status = null;
        }
        return {
          instanceId: entry.instanceId,
          moduleId: entry.moduleId,
          epoch: entry.epoch,
          ...(status && typeof status === "object" ? status : {}),
        };
      });
      const ready = instances.some((item) => item.ready === true);
      return {
        channel: "onebot",
        mode: "managed",
        controlPlane: "modules",
        registryCount: entries.length,
        ready,
        state: ready ? "ready" : (instances[0]?.state ?? "stopped"),
        instances,
      };
    },
    canServe,
    qzoneAdapter() {
      return getPrimary();
    },
    qzoneRoute,
    async reconcile() {
      return reconcile();
    },
    setFenceHandler,
    setOwnerChangeHandler,
    configEffective,
    capabilities() {
      return [];
    },
  };
}
