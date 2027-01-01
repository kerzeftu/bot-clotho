export function createScenarioDeliver({ replyFlow, onebot }) {
  if (!replyFlow || !onebot) throw new TypeError("replyFlow and onebot are required");
  return (args) =>
    replyFlow.deliverPreparedPlan(onebot, args.event, args.reply, {
      plan: args.plan,
      access: args.access,
      sourceEventIds: args.sourceEventIds,
      inputVersion: args.inputVersion,
      accessVersion: args.accessVersion,
      signal: args.signal,
      beforeSend: args.beforeSend,
      onStatus: args.onStatus,
    });
}
