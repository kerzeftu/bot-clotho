export function listUniqueAdapters(entries) {
  const seen = new Set();
  const result = [];
  for (const entry of entries ?? []) {
    if (!entry?.adapter || seen.has(entry.adapter)) continue;
    seen.add(entry.adapter);
    result.push(entry);
  }
  return result;
}

export function moduleAdapterReady(adapter) {
  try {
    return adapter?.status?.()?.ready === true;
  } catch {
    return false;
  }
}

export function pickPrimaryAdapter(entries, primaryInstanceId = null) {
  const unique = listUniqueAdapters(entries);
  if (unique.length === 0) return null;
  if (primaryInstanceId !== null && primaryInstanceId !== undefined) {
    const primary = unique.find(
      (entry) => String(entry.instanceId) === String(primaryInstanceId),
    );
    if (primary && moduleAdapterReady(primary.adapter)) return primary.adapter;
  }
  const ready = unique.find((entry) => moduleAdapterReady(entry.adapter));
  if (ready) return ready.adapter;
  if (primaryInstanceId !== null && primaryInstanceId !== undefined) {
    const primary = unique.find(
      (entry) => String(entry.instanceId) === String(primaryInstanceId),
    );
    if (primary) return primary.adapter;
  }
  return unique[0].adapter;
}

export function selectMatchingAdapter(entries, event) {
  if (!event || typeof event !== "object") return null;
  const unique = listUniqueAdapters(entries);
  if (unique.length === 0) return null;
  const route = event.route ?? event.fact?.route ?? null;
  const target = event.target ?? event.fact?.target ?? null;
  const instanceId = target?.instanceId ?? event.instanceId ?? null;
  if (instanceId !== null && instanceId !== undefined && String(instanceId).trim() !== "") {
    const match = unique.find((entry) => String(entry.instanceId) === String(instanceId));
    if (match) return match.adapter;
  }
  const botAccountId = route?.botAccountId ?? target?.accountId ?? null;
  const namespace = route?.namespace ?? target?.namespace ?? null;
  const hasNamespace = namespace !== null && namespace !== undefined && String(namespace).trim() !== "";
  const hasBotAccount = botAccountId !== null && botAccountId !== undefined && String(botAccountId).trim() !== "";
  if (hasBotAccount) {
    const matches = unique.filter((entry) => {
      const observed = entry.adapter.observedAccountId;
      if (observed === null || observed === undefined || String(observed).trim() === "") return false;
      if (String(observed) !== String(botAccountId)) return false;
      if (!hasNamespace) return true;
      return String(entry.adapter.target?.().namespace ?? entry.namespace ?? "default") === String(namespace);
    });
    return matches.length === 1 ? matches[0].adapter : null;
  }
  if (hasNamespace) {
    const matches = unique.filter(
      (entry) => String(entry.adapter.target?.().namespace ?? entry.namespace ?? "default") === String(namespace),
    );
    return matches.length === 1 ? matches[0].adapter : null;
  }
  return null;
}
