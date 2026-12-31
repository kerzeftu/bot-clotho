export function createEventState({ maxReceived = 1_000 } = {}) {
  const received = new Map();
  const inflight = new Map();
  let closed = false;

  function cached(key) {
    return received.has(key) ? received.get(key) : undefined;
  }

  function hasInflight(key) {
    return inflight.has(key);
  }

  function inflightFor(key) {
    return inflight.get(key);
  }

  function remember(key, outcome) {
    if (closed) return;
    received.set(key, outcome);
    while (received.size > maxReceived) {
      received.delete(received.keys().next().value);
    }
  }

  function begin(key, operation) {
    if (closed) throw new Error("event state is closed");
    inflight.set(key, operation);
    return operation;
  }

  function finish(key) {
    inflight.delete(key);
  }

  function inflightValues() {
    return [...inflight.values()];
  }

  function close() {
    if (closed) return { closed: true, alreadyClosed: true };
    closed = true;
    received.clear();
    inflight.clear();
    return { closed: true };
  }

  return { cached, hasInflight, inflightFor, inflightValues, remember, begin, finish, close };
}
