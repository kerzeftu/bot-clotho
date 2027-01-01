import { FirstContactCoordinator } from "../hub/scenarios/first-contact.js";
import { GroupParticipationCoordinator } from "../hub/scenarios/group-participation.js";
import { GoodnightCoordinator } from "../hub/scenarios/goodnight.js";
import { ScenarioScheduler } from "../hub/scenarios/scenario-scheduler.js";

export async function createScenarioRuntime({
  storage,
  logger = console,
  getConfig,
  getPersona,
  stage3,
  governance,
  relationships,
  identity,
  activity,
  store,
  readGate,
  chatExit,
  candidateService,
  deliver,
  followUp,
  idleExit,
  qzoneScenario,
  FirstContactCoordinatorClass = FirstContactCoordinator,
  GroupParticipationCoordinatorClass = GroupParticipationCoordinator,
  GoodnightCoordinatorClass = GoodnightCoordinator,
  ScenarioSchedulerClass = ScenarioScheduler,
}) {
  if (!storage || typeof getConfig !== "function" || typeof getPersona !== "function") {
    throw new TypeError("scenario runtime requires storage, getConfig and getPersona");
  }
  if (!stage3 || !governance || !activity || !store || !readGate || !candidateService) {
    throw new TypeError("scenario runtime requires stage3, governance, activity, store, readGate and candidateService");
  }
  if (typeof deliver !== "function") throw new TypeError("scenario runtime requires deliver");
  if (!followUp || typeof followUp.tick !== "function") throw new TypeError("scenario runtime requires followUp");
  if (!idleExit || typeof idleExit.tick !== "function") throw new TypeError("scenario runtime requires idleExit");
  if (!qzoneScenario || typeof qzoneScenario.tick !== "function") throw new TypeError("scenario runtime requires qzoneScenario");

  const firstContact = new FirstContactCoordinatorClass({
    storage, logger, getConfig, getPersona, stage3, governance, relationships,
    activity, store, readGate, candidateService, deliver,
  });
  const firstContactInit = await firstContact.init();
  if (!firstContactInit?.ok) {
    throw new Error(`初见生命周期恢复失败：${firstContactInit?.message ?? firstContactInit?.code}`);
  }

  const groupParticipation = new GroupParticipationCoordinatorClass({
    getConfig, getPersona, stage3, readGate, governance, activity, store,
    candidateService, deliver, logger,
  });

  const goodnight = new GoodnightCoordinatorClass({
    storage, getConfig, getPersona, stage3, readGate, identity, relationships,
    activity, store, chatExit, candidateService, deliver, logger,
  });
  const goodnightInit = await goodnight.init();
  if (!goodnightInit?.ok) {
    throw new Error(`晚安生命周期恢复失败：${goodnightInit?.message ?? goodnightInit?.code}`);
  }

  const scenarioScheduler = new ScenarioSchedulerClass({ logger });
  scenarioScheduler.register("follow-up", { tick: () => followUp.tick() });
  scenarioScheduler.register("idle-exit", { tick: () => idleExit.tick() });
  scenarioScheduler.register("group-participation", { tick: () => groupParticipation.tick() });
  scenarioScheduler.register("goodnight", { tick: () => goodnight.tick() });
  scenarioScheduler.register("qzone-scenario", { tick: () => qzoneScenario.tick() });

  return { firstContact, groupParticipation, goodnight, scenarioScheduler };
}
