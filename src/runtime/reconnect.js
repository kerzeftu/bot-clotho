export function createReconnectHandler({
  templateBoot,
  getConfig,
  typing,
  bridgeControlPlane,
  bridgeModuleManager,
  qzoneEdge,
  refreshBotRoute,
  qqModule,
  onebotModule,
  bridges,
  logger = console,
  safeLog = (target, level, message, error) => target?.[level]?.(message, error),
}) {
  if (typeof getConfig !== "function" || !typing || !qzoneEdge || typeof refreshBotRoute !== "function") {
    throw new TypeError("reconnect requires getConfig, typing, qzoneEdge and refreshBotRoute");
  }
  if (!qqModule || !onebotModule || !bridges) {
    throw new TypeError("reconnect requires qqModule, onebotModule and bridges");
  }

  return async function reconnect() {
    if (templateBoot || getConfig().bridges.templates?.active) {
      return { status: "partial", errors: ["模板连接请逐条核验启动；控制面变更需重启"] };
    }
    typing.stopAll();
    if (bridgeControlPlane === "modules") {
      const errors = [];
      let closeResult = null;
      try {
        closeResult = await bridgeModuleManager.close();
      } catch (error) {
        errors.push(`OneBot 模块停止: ${error?.message ?? "失败"}`);
      }
      for (const item of closeResult?.modules ?? []) {
        if (item && item.ok === false) {
          errors.push(`${item.moduleId ?? "module"}: ${item.error?.message ?? "停止失败"}`);
        }
      }
      let reconcileResult = null;
      try {
        reconcileResult = await bridgeModuleManager.reconcile();
      } catch (error) {
        errors.push(`OneBot 模块启动: ${error?.message ?? "失败"}`);
      }
      for (const item of reconcileResult?.modules ?? []) {
        if (item && item.ok === false) {
          errors.push(`${item.moduleId ?? "module"}: ${item.error?.message ?? "启动失败"}`);
        }
        for (const instance of item?.instanceResults ?? []) {
          if (instance && instance.ok === false) {
            errors.push(
              `${item.moduleId ?? "module"}/${instance.instanceId ?? "instance"}: ${
                instance.error?.message ?? "启动失败"
              }`,
            );
          }
        }
      }
      try {
        qzoneEdge.invalidateSession?.();
      } catch (error) {
        safeLog(logger, "warn", "qzone session invalidate after reconnect failed", error);
      }
      refreshBotRoute();
      return {
        status: errors.length ? "partial" : "ok",
        errors,
        qq: await qqModule.status(),
        onebot: await bridges.status(),
      };
    }
    await Promise.allSettled([qqModule.stop(), onebotModule.stop()]);
    const results = await Promise.allSettled([qqModule.start(), onebotModule.start()]);
    const errors = results
      .map((result, index) =>
        result.status === "rejected"
          ? `${index === 0 ? "QQ" : "OneBot"}: ${result.reason?.message ?? "启动失败"}`
          : null,
      )
      .filter(Boolean);
    try {
      qzoneEdge.invalidateSession?.();
    } catch (error) {
      safeLog(logger, "warn", "qzone session invalidate after reconnect failed", error);
    }
    refreshBotRoute();
    return {
      status: errors.length ? "partial" : "ok",
      errors,
      qq: await qqModule.status(),
      onebot: await bridges.status(),
    };
  };
}
