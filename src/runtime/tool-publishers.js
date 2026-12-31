export function createQzoneToolPublisher(qzone) {
  if (!qzone || typeof qzone.publish !== "function") {
    throw new TypeError("qzone.publish is required");
  }
  return async function publishQzoneForTool(text, options) {
    const result = await qzone.publish(text, options);
    if (result?.status === "sent") return result;
    const error = new Error(
      result?.message ?? `QQ 空间未确认发布（${result?.status ?? "unknown"}）`,
    );
    error.code = result?.reason ?? result?.status ?? "QZONE_NOT_SENT";
    error.dispatched =
      result?.status === "unknown" || result?.status === "sending";
    error.result = result;
    throw error;
  };
}
