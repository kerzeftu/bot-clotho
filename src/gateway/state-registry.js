/**
 * Owns the close lifecycle of gateway-local in-memory state.
 * Registration order is the shutdown order so dependencies are released
 * deterministically without duplicating close calls in the composition root.
 */
export function createGatewayStateRegistry() {
  const entries = [];
  let closed = false;

  function register(name, resource) {
    if (closed) throw new Error("gateway state registry is closed");
    if (!resource || typeof resource.close !== "function") {
      throw new TypeError(`gateway state ${name} must expose close()`);
    }
    entries.push({ name, resource });
    return resource;
  }

  async function close() {
    if (closed) return { closed: true, alreadyClosed: true };
    closed = true;
    const errors = [];
    for (const { name, resource } of entries) {
      try {
        await resource.close();
      } catch (error) {
        errors.push({ name, error });
      }
    }
    entries.length = 0;
    if (errors.length > 0) {
      const failure = new AggregateError(errors.map(({ error }) => error), "gateway state close failed");
      failure.details = errors;
      throw failure;
    }
    return { closed: true };
  }

  return Object.freeze({ register, close, get size() { return entries.length; } });
}
