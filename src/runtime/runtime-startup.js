export function createRuntimeStartup({
  templateBoot,
  bridgeControlPlane,
  bridgeModuleManager,
  qqModule,
  onebotModule,
  logger = console,
  safeLog = (target, level, message, error) => target?.[level]?.(message, error),
  setTemplateReady,
  refreshBotRoute,
  followUp,
  scenarioScheduler,
  backgroundRunner,
}) {
  if (!qqModule || !onebotModule || !bridgeModuleManager) {
    throw new TypeError("runtime startup requires qqModule, onebotModule and bridgeModuleManager");
  }
  if (typeof setTemplateReady !== "function" || typeof refreshBotRoute !== "function") {
    throw new TypeError("runtime startup requires setTemplateReady and refreshBotRoute");
  }
  if (!followUp || !scenarioScheduler || !backgroundRunner) {
    throw new TypeError("runtime startup requires followUp, scenarioScheduler and backgroundRunner");
  }

  async function startModule(module, name) {
    try {
      await module.start();
    } catch (error) {
      safeLog(logger, "error", `${name} adapter failed to start`, error);
    }
  }

  return async function startRuntime() {
    if (templateBoot) {
      setTemplateReady(true);
    } else if (bridgeControlPlane === "modules") {
      try {
        const result = await bridgeModuleManager.reconcile();
        for (const item of result?.modules ?? []) {
          if (item && item.ok === false) {
            safeLog(
              logger,
              "error",
              `bridge module ${item.moduleId ?? "unknown"} failed to reconcile`,
              item.error,
            );
          }
        }
      } catch (error) {
        safeLog(logger, "error", "bridge modules reconcile failed", error);
      }
    } else {
      await Promise.all([startModule(qqModule, "QQ"), startModule(onebotModule, "OneBot")]);
    }
    refreshBotRoute();
    if (!templateBoot) {
      await followUp.start();
      await scenarioScheduler.start();
    }
    await backgroundRunner.start();
  };
}
