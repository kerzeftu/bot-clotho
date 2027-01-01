import { BudgetService } from "../hub/budget.js";
import { currentRuntimeContext } from "../hub/runtime-context.js";

export function createBudgetRuntime({ storage, getConfig, debugState }) {
  if (!storage) throw new TypeError("storage 必须存在");
  if (typeof getConfig !== "function") throw new TypeError("getConfig 必须是函数");
  if (!debugState || typeof debugState !== "object") {
    throw new TypeError("debugState 必须是对象");
  }
  const budget = new BudgetService(storage, {
    getPolicy: () => {
      const context = currentRuntimeContext();
      const config =
        debugState.current && context?.route
          ? debugState.current.effectiveConfig(getConfig(), context.route)
          : getConfig();
      const policy = config?.budget ?? {};
      return {
        currency: policy.currency ?? null,
        dailyLimitMicros: policy.dailyLimitMicros ?? null,
        supportReserveMicros: policy.supportReserveMicros ?? 0,
        maxRequestsPerDay: policy.maxRequestsPerDay ?? null,
        maxTokensPerDay: policy.maxTokensPerDay ?? null,
      };
    },
  });
  return {
    budget,
    budgetDebugFacade: {
      isCurrent: (token) => debugState.current?.isCurrent(token) === true,
      ignoreCostFor: (sessionId) =>
        debugState.current?.ignoreCostFor(sessionId) === true,
      effectiveConfig: (config, route) =>
        debugState.current?.effectiveConfig(config, route) ?? config,
    },
  };
}
