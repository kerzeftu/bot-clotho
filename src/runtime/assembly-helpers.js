export function createConfigController(initialConfig) {
  let currentConfig = initialConfig;
  return {
    getConfig: () => currentConfig,
    setConfig(nextConfig) {
      currentConfig = nextConfig;
      return currentConfig;
    },
  };
}

export function createMigrationPreviewProvider(memoryService) {
  const store = memoryService?.store;
  if (typeof store?.previewLegacyMigration !== "function") return null;
  return (input = {}) => store.previewLegacyMigration(input);
}

export function resolveStateRoot({ env = process.env, root }) {
  const clotho = env?.CLOTHO_STATE_ROOT;
  if (clotho !== undefined && String(clotho).trim() === "") {
    throw new Error(
      "CLOTHO_STATE_ROOT 已定义但为空，拒绝启动；请提供有效路径或删除该变量",
    );
  }
  const legacy = env?.ALICE_STATE_ROOT;
  const value = clotho !== undefined ? clotho : legacy;
  return value ? root.resolve(value) : root;
}
