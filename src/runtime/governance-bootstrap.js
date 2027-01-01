import { IdentityService } from "../identity/service.js";
import { SourceService } from "../sources/service.js";
import { ListService } from "../security/lists.js";
import { GovernanceHub } from "../hub/governance.js";
import { ReadGate } from "../security/read-gate.js";

export async function createGovernanceRuntime({
  storage,
  journal,
  logger = console,
  IdentityServiceClass = IdentityService,
  SourceServiceClass = SourceService,
  ListServiceClass = ListService,
  GovernanceHubClass = GovernanceHub,
  ReadGateClass = ReadGate,
}) {
  const identity = new IdentityServiceClass(storage);
  const sources = new SourceServiceClass(storage);
  const sourcesInit = await sources.init();
  if (!sourcesInit?.ok) {
    throw new Error(`治理日志不可用：${sourcesInit?.message ?? sourcesInit?.code}`);
  }
  const lists = new ListServiceClass(storage);
  const hub = new GovernanceHubClass({
    storage,
    identity,
    sources,
    lists,
    delivery: journal,
    logger,
  });
  const readGate = new ReadGateClass({ hub, storage, logger });
  return { identity, sources, lists, hub, readGate };
}
