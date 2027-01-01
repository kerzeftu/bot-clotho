import { PersonaService } from "../persona/identity-service.js";
import { PersonaRuntime } from "../persona/runtime.js";
import { PersonaSnapshotService } from "../persona/studio/snapshot-service.js";
import { PersonaDraftService } from "../persona/studio/draft-service.js";
import { PersonaPublishService } from "../persona/publish-service.js";
import { AccountService } from "../identity/account-service.js";

export function createPersonaRuntime({
  storage,
  getConfig,
  logger = console,
  warn = (message) => logger.warn?.(message),
  AccountServiceClass = AccountService,
  PersonaServiceClass = PersonaService,
  PersonaSnapshotServiceClass = PersonaSnapshotService,
  PersonaPublishServiceClass = PersonaPublishService,
  PersonaDraftServiceClass = PersonaDraftService,
  PersonaRuntimeClass = PersonaRuntime,
}) {
  const personaAccountService = new AccountServiceClass(storage);
  const personaService = new PersonaServiceClass(storage);
  const personaSnapshotService = new PersonaSnapshotServiceClass(storage);
  const personaPublishService = new PersonaPublishServiceClass(storage, {
    personaService,
    snapshotService: personaSnapshotService,
  });
  const personaDraftService = new PersonaDraftServiceClass(storage);
  const personaRuntime = new PersonaRuntimeClass({
    accountService: personaAccountService,
    personaService,
    snapshotService: personaSnapshotService,
    getConfig,
    warn,
    storage,
  });
  const resolveScenarioPersona = async (context = null) => {
    const result = await personaRuntime.resolve({
      accountId: null,
      routeId:
        typeof context?.routeId === "string" && context.routeId
          ? context.routeId
          : null,
      purpose:
        typeof context?.purpose === "string" && context.purpose
          ? context.purpose
          : "chat",
      pinned: context?.pinned ?? null,
    });
    if (!result?.ok) {
      warn(`场景人格解析失败：${result?.message ?? result?.code ?? "unknown"}`);
      return null;
    }
    const resolved = result.value;
    const snapshot = resolved.snapshot;
    return {
      ...snapshot,
      personaId: resolved.personaId ?? snapshot?.personaId ?? null,
      bindingRev: resolved.bindingRev ?? null,
      packageRev: resolved.packageRev ?? snapshot?.packageRev ?? null,
      bindingActive: resolved.bindingActive === true,
      personaSource: resolved.personaSource ?? null,
    };
  };
  return {
    personaAccountService,
    personaService,
    personaSnapshotService,
    personaPublishService,
    personaDraftService,
    personaRuntime,
    resolveScenarioPersona,
  };
}
