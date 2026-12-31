export function createDisabledQqModuleFacade() {
  return {
    get adapter() {
      return null;
    },
    async start() {},
    async stop() {},
    async status() {
      return {
        channel: "qq",
        enabled: false,
        running: false,
        ready: false,
        state: "disabled",
        reason:
          "controlPlane=modules：qq-official 未由 BridgeModuleManager 接管",
      };
    },
    setFriendRequestHandler() {},
  };
}
