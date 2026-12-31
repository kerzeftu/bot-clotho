export function createShutdownHandler({
  getServer,
  setTemplateReady,
  gate,
  templateHost,
  delivery,
  sentRegistry,
  corrections,
  interactions,
  coordinatorReplyState,
  batcher,
  typing,
  backgroundObserver,
  backgroundRunner,
  userUnderstanding,
  autonomy,
  qzoneComments,
  qzoneScenario,
  scenarioScheduler,
  followUp,
  bridgeControlPlane,
  bridgeModuleManager,
  qqModule,
  onebotModule,
  qzone,
  inflightEvents,
  eventState,
  groupParticipation,
  firstContact,
  goodnight,
  stage3,
  debugSessions,
  actions,
  backupManager,
  engine,
  conversationState,
  store,
  vectorRuntime,
  stickers,
  resources,
  storage,
  gatewayState,
}) {
  let closing = false;
  return async function shutdown(signal) {
    if (closing) return;
    closing = true;
    console.log(`收到 ${signal}，正在停止…`);
    setTemplateReady(false);
    gate.setReady(false);
    await templateHost.shutdown();
    if (gatewayState) await gatewayState.close();
    else {
      await delivery.close();
      sentRegistry?.close?.();
      corrections?.close?.();
    }
    batcher.stop();
    if (!gatewayState) {
      typing.close?.();
      interactions?.close?.();
      coordinatorReplyState?.close?.();
    }
    await backgroundObserver.flush().catch(() => {});
    await backgroundRunner.stop();
    backgroundObserver.close();
    await userUnderstanding.stop();
    const server = getServer();
    if (server) {
      server.closeIdleConnections?.();
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 3_000);
        timer.unref?.();
        server.close(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await Promise.allSettled([
      autonomy.stop(),
      qzoneComments.stop(),
      qzoneScenario.stop(),
      scenarioScheduler.stop(),
      followUp.stop(),
      bridgeControlPlane === "modules" ? bridgeModuleManager.close() : qqModule.stop(),
      bridgeControlPlane === "modules" ? Promise.resolve() : onebotModule.stop(),
      qzone.stop(),
    ]);
    await Promise.allSettled(eventState ? eventState.inflightValues() : [...inflightEvents.values()]);
    eventState?.close?.();
    await groupParticipation?.close();
    firstContact.close();
    await goodnight?.close();
    await stage3.close();
    await firstContact.drain();
    await groupParticipation?.drain();
    await goodnight?.drain();
    await debugSessions.close();
    if (actions) await actions.close();
    await backupManager?.close();
    await Promise.allSettled([
      engine.close({ timeoutMs: 2_000 }),
      conversationState.flush(),
      userUnderstanding.flush(),
    ]);
    await Promise.allSettled([
      vectorRuntime.close(),
      store.close(),
    ]);
    await Promise.allSettled([
      stickers?.stop?.(),
      resources.cleanupTemporaryFiles(),
    ]);
    await storage.close();
  };
}
