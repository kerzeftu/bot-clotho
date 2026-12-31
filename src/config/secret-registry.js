const freezePath = (path) => Object.freeze([...path]);

/**
 * Secret fields whose blank values mean “keep the value already persisted”.
 * Keep this list declarative so adding a provider does not duplicate merge code.
 */
export const SECRET_REGISTRY = Object.freeze([
  ...[
    ["ai", "apiKey"],
    ["qq", "secret"],
    ["onebot", "token"],
    ["webSearch", "apiKey"],
    ["inputMedia", "asr", "apiKey"],
    ["inputMedia", "vision", "apiKey"],
    ["mediaGeneration", "image", "apiKey"],
    ["mediaGeneration", "audio", "apiKey"],
    ["vector", "remote", "apiKey"],
  ].map((path) => Object.freeze({ path: freezePath(path) })),
  Object.freeze({
    collectionPath: freezePath(["bridges", "instances"]),
    secretPath: freezePath(["transport", "token"]),
    identityKey: "instanceId",
  }),
]);

function getPath(value, path) {
  let current = value;
  for (const key of path) {
    if (current == null) return undefined;
    current = current[key];
  }
  return current;
}

function setPath(value, path, replacement) {
  let current = value;
  for (const key of path.slice(0, -1)) {
    if (current == null) return;
    current = current[key];
  }
  if (current != null) current[path[path.length - 1]] = replacement;
}

/** Preserve existing secrets when a config update submits blank placeholders. */
export function preserveBlankSecrets(next, previous) {
  for (const entry of SECRET_REGISTRY) {
    if (entry.path) {
      const candidate = getPath(next, entry.path);
      if (typeof candidate === "string" && !candidate.trim()) {
        setPath(next, entry.path, getPath(previous, entry.path) ?? "");
      }
      continue;
    }
    const nextItems = getPath(next, entry.collectionPath);
    if (!Array.isArray(nextItems)) continue;
    const previousItems = Array.isArray(getPath(previous, entry.collectionPath))
      ? getPath(previous, entry.collectionPath)
      : [];
    const previousById = new Map(
      previousItems.map((item) => [String(item?.[entry.identityKey] ?? ""), item]),
    );
    for (const [index, item] of nextItems.entries()) {
      const candidate = getPath(item, entry.secretPath);
      if (typeof candidate !== "string" || candidate.trim()) continue;
      const prior =
        previousById.get(String(item?.[entry.identityKey] ?? "")) ?? previousItems[index];
      setPath(item, entry.secretPath, getPath(prior, entry.secretPath) ?? "");
    }
  }
  return next;
}
