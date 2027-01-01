import { TemplateHost } from "../bridges/template-host.js";
import { TemplateOwners } from "../bridges/template-owners.js";

export function createTemplateRuntime({
  accountService,
  personaRuntime,
  snapshotService,
  getConfig,
  guardSend,
  ready,
  admit,
  fence,
  TemplateHostClass = TemplateHost,
  TemplateOwnersClass = TemplateOwners,
}) {
  if (!accountService || !personaRuntime || !snapshotService) {
    throw new TypeError("template runtime requires accountService, personaRuntime and snapshotService");
  }
  if (typeof getConfig !== "function" || typeof guardSend !== "function" || typeof ready !== "function" || typeof admit !== "function" || typeof fence !== "function") {
    throw new TypeError("template runtime requires getConfig, guardSend, ready, admit and fence");
  }
  const owners = new TemplateOwnersClass({ accountService, personaRuntime, snapshotService });
  return new TemplateHostClass({
    owners,
    getConfig,
    guardSend,
    ready,
    admit,
    fence,
  });
}
