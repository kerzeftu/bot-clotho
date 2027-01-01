import { ResourceRepository } from "../resources/repository.js";
import { InputMediaStore } from "../input-media/store.js";
import { createInputMediaService } from "../input-media/service.js";
import { MediaGenerationStore } from "../media-generation/store.js";
import { createMediaGenerationService } from "../media-generation/service.js";

export async function createResourceMediaRuntime({
  storage,
  stateRoot,
  sources,
  budget,
  logger = console,
  ResourceRepositoryClass = ResourceRepository,
  InputMediaStoreClass = InputMediaStore,
  MediaGenerationStoreClass = MediaGenerationStore,
  createInputMediaServiceImpl = createInputMediaService,
  createMediaGenerationServiceImpl = createMediaGenerationService,
}) {
  const resources = new ResourceRepositoryClass({
    storage,
    root: stateRoot,
    sourceRecords: (keys) => sources.sourceRecords(keys),
    logger,
  });
  await resources.init();
  try {
    const cleaned = await resources.cleanup();
    if (cleaned?.temporary?.removed || cleaned?.expired?.cleaned) {
      logger.info?.(
        `资源清理：临时 ${cleaned.temporary.removed}，过期 ${cleaned.expired.cleaned}`,
      );
    }
  } catch (error) {
    logger.warn?.(`资源启动清理失败：${error?.message ?? error}`);
  }

  const inputMediaStore = new InputMediaStoreClass(storage);
  const inputMedia = createInputMediaServiceImpl({
    resources,
    sources,
    store: inputMediaStore,
    budget,
    logger,
  });
  const mediaGenerationStore = new MediaGenerationStoreClass(storage);
  const generation = createMediaGenerationServiceImpl({
    resources,
    sources,
    store: mediaGenerationStore,
    budget,
    logger,
  });
  try {
    const recovered = await generation.recover();
    if (recovered?.tasks > 0 || recovered?.attempts > 0) {
      logger.info?.(`生成媒体恢复：任务 ${recovered.tasks}，尝试 ${recovered.attempts}`);
    }
  } catch (error) {
    logger.warn?.(`生成媒体恢复失败：${error?.message ?? error}`);
  }
  return { resources, inputMediaStore, inputMedia, generation };
}
