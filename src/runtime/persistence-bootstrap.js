import { ConversationDeliveryQueue } from "../gateway/delivery.js";
import { DeliveryRepository } from "../storage/delivery.js";
import { SqliteStorage } from "../storage/sqlite.js";
import { Store } from "../store.js";
import { LearningRepository } from "../learning/repository.js";

export async function createPersistenceBootstrap({
  stateRoot,
  root,
  getConfig,
  logger = console,
  gatewayState,
  gate,
}) {
  if (!stateRoot) throw new TypeError("stateRoot 必须存在");
  if (!root) throw new TypeError("root 必须存在");
  if (!gatewayState || typeof gatewayState.register !== "function") {
    throw new TypeError("gatewayState 必须提供 register");
  }
  const delivery = new ConversationDeliveryQueue();
  gatewayState.register("delivery", delivery);
  const storage = new SqliteStorage(stateRoot);
  const store = new Store(stateRoot, { storage });
  await store.init();

  let backupManager = null;
  try {
    const { createBackupManager } = await import("../storage/backup-manager.js");
    backupManager = createBackupManager({
      storage,
      root,
      stateRoot,
      getConfig,
      logger,
    });
    await backupManager.start();
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND") throw error;
    try {
      logger?.error?.("备份 manager 模块尚未落地，/api/backups 暂不可用", error);
    } catch {}
  }

  const learning = new LearningRepository(storage);
  const canImportLegacy = gate?.restoreState?.().governanceComplete === true;
  const journal = new DeliveryRepository(storage);
  const recovery = await journal.recover();
  await journal.flushAudit();
  return {
    delivery,
    storage,
    store,
    backupManager,
    learning,
    canImportLegacy,
    journal,
    recovery,
  };
}
