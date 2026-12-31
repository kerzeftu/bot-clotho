export function createLateStage3(state, logger = console) {
  void logger;
  const requireInstance = () => {
    if (state.instance) return state.instance;
    const error = new Error("阶段3统一工作尚未装配");
    error.code = "STAGE3_BLOCKED";
    throw error;
  };
  return {
    captureWork: (options) => requireInstance().captureWork(options),
    currentWork: () => state.instance?.currentWork() ?? null,
    runWork: (options, work) => requireInstance().runWork(options, work),
    canLearn: (origin) => requireInstance().canLearn(origin),
    cancelForDebug: (options) =>
      state.instance?.cancelForDebug(options) ??
      Promise.resolve({ cancelled: 0, aborting: 0, sessionId: null, routeIds: [] }),
    close: () =>
      state.instance?.close() ??
      Promise.resolve({ closed: true, cancelled: 0, aborted: 0 }),
    get relationships() {
      return state.instance?.relationships ?? null;
    },
    get rhythm() {
      return state.instance?.rhythm ?? null;
    },
    get activity() {
      return state.instance?.activity ?? null;
    },
    get ready() {
      return Boolean(state.instance);
    },
  };
}
