import { mediaOrigin } from '../message-batcher.js';
import { eventSourceIds } from '../core/conversation.js';

export async function sourceKeysForMedia(gate, ids) {
  if (!gate || !ids?.length) return [];
  try {
    const keys = await gate.sourceKeysForEventIds(ids);
    return Array.isArray(keys) ? keys.filter(key => typeof key === 'string' && key.trim()) : [];
  } catch {
    return [];
  }
}

export async function resolveOrigin(event, item, gate, sourceKeys, index) {
  const origin = mediaOrigin(item);
  const ids = eventSourceIds(event);
  if (!origin) {
    if (ids.length > 1 || event.mergedCount > 1) return null;
    return { eventIds: ids, sourceKeys, index, platformMessageId: String(event.fact?.platformEventId ?? event.id ?? '') };
  }
  if (origin.eventIds.length !== 1 || !origin.platformMessageId || !ids.includes(origin.eventIds[0])) return null;
  const keys = ids.length === 1 ? sourceKeys : await sourceKeysForMedia(gate, origin.eventIds);
  if (!keys.length || !keys.every(key => sourceKeys.includes(key))) return null;
  return { ...origin, sourceKeys: keys };
}
