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
