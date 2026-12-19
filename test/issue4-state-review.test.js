import assert from "node:assert/strict";
import test from "node:test";

import { normalizeConversationReview } from "../src/conversation-state.js";
import {
  conversationStateReviewFor,
  normalizeGenerationOutcome,
} from "../src/conversation/outcome.js";
import { commitTurn } from "../src/gateway/commit.js";

function fullReview() {
  return normalizeConversationReview({
    reply: "嗯。",
    silence: false,
    topic: "有点累",
    unfinished: "",
    preference: "",
    emotion: "concerned",
    emotionIntensity: 0.4,
    globalEmotion: {
      action: "warm",
      happiness: 0,
      energy: -1,
      interest: 0,
      calm: 1,
    },
  });
}

function fakeEngine({ rejectUpdate = false } = {}) {
  const calls = { updates: 0, state: null, warnings: 0, scheduled: 0 };
  const engine = {
    store: { append: async () => {} },
    sources: null,
    readGate: null,
    conversationState: {
      updateTurn: async (input) => {
        calls.updates += 1;
        calls.state = input;
        if (rejectUpdate) throw new Error("state storage unavailable");
      },
    },
    _commitAccessCurrent: async () => true,
    _stage3TurnEntry: (turn) => ({ turn }),
    _stage3CanLearn: async () => true,
    _recordUnderstanding: () => {},
    _applyRelationshipTurn: async () => {},
    _scheduleMemory: () => {
      calls.scheduled += 1;
    },
    _dedupe: new Map(),
    _requestKey: () => "request-key",
    _serialize: async (_key, fn) => fn(),
    _logWarning: () => {
      calls.warnings += 1;
    },
  };
  return { engine, calls };
}

function makeTurn({ stateReview = null } = {}) {
  return {
    conversationKey: "conversation-1",
    stateKey: "a".repeat(64),
    event: { sourceEventIds: ["event-1"] },
    userText: "你好",
    assistantText: "在呢",
    deliveredAssistantCount: 0,
    committed: false,
    config: {},
    stateReview,
    styleFlags: null,
    access: null,
    weakMedia: false,
    localCommand: false,
    history: [],
  };
}

test("cost review metadata is never accepted as conversation state review", () => {
  const outcome = normalizeGenerationOutcome({
    kind: "reply",
    reply: { text: "嗯" },
    review: { mode: "cost", applied: false, silent: false },
  });
  assert.deepEqual(outcome.review, { mode: "cost", applied: false, silent: false });
  assert.equal(conversationStateReviewFor(outcome), null);
  assert.equal(conversationStateReviewFor({ review: outcome.review }), null);
});

test("full review survives normalization and is exposed as stateReview", () => {
  const review = fullReview();
  assert.ok(review?.globalEmotion?.action);
  const outcome = normalizeGenerationOutcome({
    kind: "reply",
    reply: { text: "嗯" },
    review: { mode: "review", applied: true, silent: false },
    stateReview: review,
  });
  assert.deepEqual(outcome.stateReview, review);
  assert.deepEqual(conversationStateReviewFor(outcome), review);
});

test("cost coordinator turn commits without invoking conversation state update", async () => {
  const { engine, calls } = fakeEngine();
  const turn = makeTurn();
  const committed = await commitTurn(
    engine,
    { turn },
    { assistantUnitId: "unit-1" },
  );
  assert.equal(committed, true);
  assert.equal(calls.updates, 0);
  assert.equal(turn.finalized, true);
  assert.equal(calls.scheduled, 1);
});

test("full review reaches conversation state update once", async () => {
  const { engine, calls } = fakeEngine();
  const review = fullReview();
  const turn = makeTurn({ stateReview: review });
  const committed = await commitTurn(
    engine,
    { turn },
    { assistantUnitId: "unit-1" },
  );
  assert.equal(committed, true);
  assert.equal(calls.updates, 1);
  assert.deepEqual(calls.state.review, review);
  assert.equal(calls.state.conversationKey, turn.stateKey);
});

test("async conversation state rejection is logged without undoing the turn commit", async () => {
  const { engine, calls } = fakeEngine({ rejectUpdate: true });
  const turn = makeTurn({ stateReview: fullReview() });
  const committed = await commitTurn(
    engine,
    { turn },
    { assistantUnitId: "unit-1" },
  );
  assert.equal(committed, true);
  assert.equal(calls.updates, 1);
  assert.equal(calls.warnings, 1);
  assert.equal(turn.finalized, true);
  assert.equal(calls.scheduled, 1);
});
