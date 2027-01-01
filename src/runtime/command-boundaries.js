import { BindingCommandRouter } from "../hub/binding-commands.js";
import { GoodnightPreferenceCommand } from "../hub/goodnight-preference.js";

export function createCommandBoundaries({
  identity,
  binding,
  relationships,
  getConfig,
  gate,
  canDeliver,
  sendControl,
  logger = console,
  queue,
  journal,
  registry,
  BindingCommandRouterClass = BindingCommandRouter,
  GoodnightPreferenceCommandClass = GoodnightPreferenceCommand,
}) {
  if (!identity || !binding || !relationships || typeof getConfig !== "function" || !gate) {
    throw new TypeError("command boundaries require identity, binding, relationships, getConfig and gate");
  }
  if (typeof canDeliver !== "function" || typeof sendControl !== "function") {
    throw new TypeError("command boundaries require canDeliver and sendControl");
  }
  const bindingRouter = new BindingCommandRouterClass({
    binding,
    getConfig,
    gate,
    canDeliver,
    logger,
    queue,
    journal,
    registry,
  });
  const goodnightPreference = new GoodnightPreferenceCommandClass({
    identity,
    relationships,
    getConfig,
    gate,
    canDeliver,
    send: sendControl,
    logger,
  });
  return { bindingRouter, goodnightPreference };
}
