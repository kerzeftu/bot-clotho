import {
  conversationKeyFor,
  eventSourceIds,
} from "../core/conversation.js";
import { conversationStateReviewFor } from "../conversation/outcome.js";
import { eventHistoryText } from "../message-batcher.js";

export function createConversationReplyState() {
  const replies = new Map();
  const supplementState = new WeakMap();

  function supplementsFor(request) {
    if (supplementState.get(request) === true) return [];
    const raw = typeof request?.getSupplements === "function"
      ? request.getSupplements() ?? []
      : Array.isArray(request?.supplements) ? request.supplements : [];
    const texts = [];
    for (const supplement of raw) {
      if (typeof supplement === "string") {
        if (supplement.trim()) texts.push(supplement);
        continue;
      }
      if (!supplement || typeof supplement !== "object") continue;
      const text = eventHistoryText(supplement);
      if (!text || !text.trim()) continue;
      const sourceEventIds = (supplement.sourceEventIds ?? []).filter(
        (id) => typeof id === "string" && id,
      );
      texts.push(sourceEventIds.length ? { text, sourceEventIds } : text);
    }
    return texts;
  }

  function replyFor({ prepared, turnView, request, outcome, config }) {
    const existing = replies.get(turnView.turnId);
    if (existing) return existing;
    const event = request.event;
    const access = prepared?.planInput?.access ?? null;
    const sourceSnapshot = prepared?.planInput?.sourceSnapshot ?? null;
    const replyText = outcome?.reply?.text ?? "";
    const reply = {
      text: replyText,
      faces: Array.isArray(outcome?.reply?.faces) ? outcome.reply.faces.slice() : [],
      images: Array.isArray(outcome?.reply?.images) ? outcome.reply.images.slice() : [],
      media: Array.isArray(outcome?.reply?.media) ? outcome.reply.media.slice() : [],
      turn: {
        conversationKey: prepared?.conversationKey ?? conversationKeyFor(event),
        stateKey: prepared?.stateKey ?? null,
        userText: prepared?.userText ?? event?.text ?? "",
        assistantText: replyText || null,
        memoryKey: prepared?.memoryKey ?? null,
        history: [],
        config,
        event,
        explicitRemembered: false,
        stateReview: conversationStateReviewFor(outcome),
        styleFlags: null,
        access,
        sourceSnapshot,
        evidenceSnapshot: prepared?.contextRefs?.evidenceSnapshot ?? sourceSnapshot,
        evidenceKeys: prepared?.contextRefs?.evidenceSnapshot?.keys ?? [],
        sourceEventIds: prepared?.planInput?.sourceEventIds ?? eventSourceIds(event),
        contextRefs: prepared?.contextRefs ?? null,
        weakMedia: prepared?.weakMedia === true,
        localCommand: prepared?.contextRefs?.localCommand === true,
      },
    };
    replies.set(turnView.turnId, reply);
    return reply;
  }

  function markSupplementsCommitted(request) {
    supplementState.set(request, true);
  }

  function forget(turnId) {
    replies.delete(turnId);
  }

  function close() {
    replies.clear();
    return { closed: true };
  }

  return { supplementsFor, replyFor, markSupplementsCommitted, forget, close };
}
